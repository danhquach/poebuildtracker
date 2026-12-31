import { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import { unwatchFile, watch, watchFile, type FSWatcher } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { basename, join, parse } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PobCodeError, parseCharacterInput } from '../core/pobCode';
import { groupGuides } from '../core/buildGuide';
import { createLogState } from '../core/clientLog';
import { pickGuide, pickStage } from '../core/stage';
import { MAX_DESCRIPTION, buildReport, reportLink, tooLong, type Report } from '../core/report';
import { buildState } from '../core/stateExport';
import type { CharacterSnapshot, Guide, LogState } from '../core/types';
import { buildViewModel, guideTitle, type ViewModel } from '../renderer/view';
import { LogTailer, readFromFile, restoreLogState } from './logTail';
import { collectBuildFiles, guideRoots, importGuide, importedGuideKeys, readGuideFiles, removeImportedGuide } from './guideImport';
import { forgetShownSnapshot, moveSnapshot } from './clear';
import { MAXROLL_FAIL, fetchMaxrollCode } from './maxroll';
import { PobWatcher, shouldBind } from './pobWatch';
import { autoUpdater } from 'electron-updater';
import { UpdateController, type UpdateState } from './autoUpdate';
import { checkForUpdate } from './updates';
import { buildPlannerDir, discoverClientLog, gameDirFromLog, parseRegQuery, type Fs } from './paths';
import type * as GameData from './gameData';
import { ICON_SCHEME, Icons } from './icons';
import { StateExporter } from './stateExporter';
import { Store } from './store';

interface Settings {
  logPath?: string;
  guidePick?: { key: string; loadedFile: string | undefined };
  stagePick?: { stage: string; act: number | undefined };
  /** A saved PoB2 build the app re-reads on every save. */
  pobFile?: string;
  /** Names in the game log the user marked "Not me". */
  notMine?: string[];
  /** When each imported guide was loaded, by guide key. */
  guideLoadedAt?: Record<string, string>;
  /** The panels set to All instead of To do. */
  showAll?: { gems?: boolean; gear?: boolean };
  /** Ask GitHub for a newer release (default on). Off → no request at all. */
  checkUpdates?: boolean;
}
/** Snapshots are bound to the game's active character at paste time ('' when there is no log). */
interface Snapshots { byChar: Record<string, CharacterSnapshot>; last?: string }
interface SavedLog { version?: number; path: string; offset: number; state: LogState }
/** Raise it when the log is read differently: a state saved by an older version is then rebuilt from the whole log. */
const LOG_VERSION = 3;

const MAX_POB_FILE = 4 * 1024 * 1024;
const POLL_MS = 2000;

let store: Store;
let settings: Settings;
let snapshots: Snapshots;
let guides: Guide[] = [];
/** Keys of guides loaded with Load guide (the only ones Clear can remove). */
let importedKeys = new Set<string>();
let logPath: string | undefined;
let logState: LogState = createLogState();
let logError: string | undefined;
let tailer: LogTailer | undefined;
let watcher: FSWatcher | undefined;
let timer: NodeJS.Timeout | undefined;
let win: BrowserWindow | undefined;
let pobWatcher: PobWatcher | undefined;
let pobError: string | undefined;
/** When the watched PoB file was last saved, as of the last read. */
let pobSavedAt: string | undefined;
let icons: Icons | undefined;
const UPDATE_EVERY_MS = 24 * 60 * 60 * 1000;

const realFs: Fs = {
  exists: (p) => access(p).then(() => true, () => false),
  read: (p) => readFile(p, 'utf8'),
};

function steamPath(): Promise<string | undefined> {
  if (process.platform !== 'win32') return Promise.resolve(undefined);
  return new Promise((done) =>
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, out) =>
      done(err ? undefined : parseRegQuery(out)),
    ),
  );
}

/** Guides from `<userData>/guides` (Load guide) and the game's BuildPlanner folder. With none, the guide line says what to do. */
async function reloadGuides(): Promise<void> {
  const buildPlanner = process.env.POE_BUILDPLANNER || buildPlannerDir(app.getPath('documents'));
  guides = groupGuides(await readGuideFiles(guideRoots(buildPlanner, app.getPath('userData'))));
  importedKeys = await importedGuideKeys(join(app.getPath('userData'), 'guides'));
}

function snapshot(): CharacterSnapshot | undefined {
  const { byChar, last } = snapshots;
  const active = logState.active ?? '';
  if (Object.hasOwn(byChar, active)) return byChar[active];
  return last !== undefined && Object.hasOwn(byChar, last) ? byChar[last] : undefined;
}

type WindowView = ViewModel & { logPath?: string; needsLog: boolean; watching: boolean; appVersion: string; checkUpdates: boolean; update?: UpdateState; hasCharacter: boolean; guideImported: boolean; logCharacter?: string; showAll: { gems: boolean; gear: boolean }; mapState: 'loading' | 'ready' | 'failed' };
/** The guide and stage on show, and when that guide was loaded. */
function shown() {
  const guide = pickGuide(guides, logState.loadedGuideFile, settings.guidePick);
  const stage = guide?.stages.length ? pickStage(guide, logState.act, settings.stagePick) : undefined;
  // Keys were the bare link before v0.2.1: a guide loaded then still shows its load time.
  const at = (k: string) => (settings.guideLoadedAt && Object.hasOwn(settings.guideLoadedAt, k) ? settings.guideLoadedAt[k] : undefined);
  const loadedAt = guide ? (at(guide.key) ?? at(guide.key.split('#')[0]!)) : undefined;
  return { guide, stage, loadedAt };
}

function view(): WindowView {
  const { guide, stage, loadedAt } = shown();
  const vm = buildViewModel(guide, stage, snapshot(), logPath ? logState : undefined, {
    guides,
    ...(settings.pobFile ? { pobFile: settings.pobFile } : {}),
    ...(loadedAt ? { guideLoadedAt: loadedAt } : {}),
    ...(icons ? { icons } : {}),
    ...(icons?.passives ? { tree: icons.passives } : {}),
    ...(icons?.treeMap ? { map: icons.treeMap } : {}),
  });
  const notices = [...(logError ? [logError] : []), ...(pobError ? [pobError] : []), ...(icons?.notice ? [icons.notice] : []), ...vm.notices];
  return { ...vm, mapState: icons?.mapState ?? 'loading', notices, ...(logPath ? { logPath } : {}), needsLog: !logPath, watching: !!settings.pobFile, hasCharacter: !!snapshot() || !!settings.notMine?.length, ...(logPath && logState.active !== undefined ? { logCharacter: logState.active } : {}), guideImported: !!guide && importedKeys.has(guide.key), appVersion: app.getVersion(), showAll: { gems: settings.showAll?.gems === true, gear: settings.showAll?.gear === true }, checkUpdates: settings.checkUpdates !== false, ...(updates.state ? { update: updates.state } : {}) };
}

// The installed app downloads and installs updates itself (electron-updater, this repo's GitHub releases).
// A dev build has no installer to update, so it only points at the release page.
const updates = new UpdateController({
  updater: app.isPackaged && process.platform === 'win32' ? autoUpdater : undefined,
  fallback: () => checkForUpdate(app.getVersion(), { enabled: true }),
  enabled: () => settings.checkUpdates !== false,
  onChange: () => push(),
  // Only reached with a URL checkForUpdate verified as this repo's release page.
  openPage: (url) => void shell.openExternal(url),
});

function currentState() {
  const { guide, stage, loadedAt } = shown();
  return buildState({
    appVersion: app.getVersion(),
    guide,
    guideName: guide && guideTitle(guide.title),
    guideLoadedAt: loadedAt,
    stage,
    snap: snapshot(),
    log: logPath ? logState : undefined,
    tree: icons?.passives,
    map: icons?.treeMap,
    sourceFile: settings.pobFile,
    sourceFileModifiedAt: pobSavedAt,
  });
}

/** `<userData>/state.json`: the state on show, for other programs to read. */
const stateFile = new StateExporter(currentState, (state) => store.save('state', state, 2));

/** The report last shown in the preview: the only one that can be sent. */
let previewed: Report | undefined;
function previewReport(description: string): (Report & { paste: boolean }) | { error: string } {
  previewed = undefined;
  const pob = settings.pobFile;
  const report = buildReport({
    description,
    state: currentState(),
    notices: view().notices,
    mine: [...(logState.active ? [logState.active] : []), ...Object.keys(snapshots.byChar), ...(pob ? [basename(pob), parse(pob).name] : []), basename(app.getPath('home'))],
    others: [...Object.keys(logState.chars), ...logState.others, ...(settings.notMine ?? [])],
  });
  if (tooLong(report)) return { error: "This report is too long for GitHub, so it can't be sent" };
  previewed = report;
  return { ...report, paste: reportLink(report).paste };
}

function push() {
  stateFile.schedule();
  win?.webContents.send('state:changed', view());
}

let saveAt = 0;
function saveLog(force = false) {
  if (!tailer || !logPath) return;
  if (!force && Date.now() - saveAt < 10_000) return;
  saveAt = Date.now();
  store.save('log', { version: LOG_VERSION, path: logPath, offset: tailer.offset, state: logState } satisfies SavedLog);
}

let polling: Promise<void> | undefined;
function poll(): Promise<void> {
  // One read at a time: a watch event during a read waits for it, then reads what is left.
  polling ??= (async () => {
    if (!tailer) return;
    const before = tailer.offset;
    try {
      logState = await tailer.poll(logState);
      logError = undefined;
    } catch {
      logError = `Can't read the game log at ${tidy(tailer.path)}`;
    }
    if (tailer.offset !== before) {
      saveLog();
      push();
    }
  })().finally(() => (polling = undefined));
  return polling;
}

/** `rescan`: read the whole log again instead of going on from the saved state. */
async function followLog(path: string | undefined, rescan = false) {
  watcher?.close();
  watcher = undefined;
  clearInterval(timer);
  // A read under way would put its old state back.
  await polling;
  const fresh = () => createLogState(settings.notMine);
  logPath = path;
  logState = fresh();
  tailer = undefined;
  if (!path) return;
  const saved = rescan ? undefined : store.load<SavedLog | undefined>('log', undefined);
  if (saved?.version === LOG_VERSION && saved.path === path && Number.isSafeInteger(saved.offset) && saved.offset >= 0 && saved.state?.chars) {
    logState = restoreLogState(saved.state);
    tailer = new LogTailer(path, readFromFile, saved.offset, fresh);
  } else {
    tailer = new LogTailer(path, readFromFile, 0, fresh);
  }
  await poll();
  saveLog(true);
  try {
    watcher = watch(path, () => void poll());
  } catch {
    // Polling below still follows the file.
  }
  timer = setInterval(() => void poll(), POLL_MS);
}

function bindSnapshot(text: string): ViewModel | { error: string } {
  let snap: CharacterSnapshot;
  try {
    snap = parseCharacterInput(text, new Date().toISOString());
  } catch (e) {
    // Review Focus 4: the old snapshot is kept.
    return { error: e instanceof PobCodeError ? e.message : 'not a valid PoB code' };
  }
  return bindParsed(snap);
}

/** Binds a snapshot to the game's active character (or '' with no log). */
function bindParsed(snap: CharacterSnapshot): ViewModel {
  const key = logState.active ?? '';
  snapshots.byChar[key] = snap;
  snapshots.last = key;
  store.save('snapshots', snapshots);
  const vm = view();
  push();
  return vm;
}

async function readPobFile(p: string): Promise<{ text: string; mtime: string }> {
  pobSavedAt = undefined;
  const s = await stat(p);
  pobSavedAt = s.mtime.toISOString();
  if (s.size > MAX_POB_FILE) throw new Error('too large');
  return { text: await readFile(p, 'utf8'), mtime: s.mtime.toISOString() };
}

/** Follows a saved PoB2 build: `watchFile` polls the file's stats, so PoB's save-by-replace is still seen. */
async function watchPob(path: string | undefined) {
  if (pobWatcher) {
    unwatchFile(pobWatcher.path);
    pobWatcher.close();
  }
  pobWatcher = undefined;
  pobError = undefined;
  pobSavedAt = undefined;
  if (!path) return;
  const w = new PobWatcher(
    path,
    readPobFile,
    (snap) => {
      pobError = undefined;
      // Only a save newer than what the active character has: an old file never overwrites a newer paste.
      const key = logState.active ?? '';
      const cur = Object.hasOwn(snapshots.byChar, key) ? snapshots.byChar[key] : undefined;
      if (shouldBind(cur?.takenAt, snap.takenAt)) bindParsed(snap);
      else push();
    },
    (msg) => {
      pobError = msg;
      push();
    },
  );
  pobWatcher = w;
  watchFile(path, { interval: 1000 }, () => w.trigger());
  await w.flush();
}

/**
 * Icons from the game's own art, read from the install next to the log (Steam: <game>\\logs\\Client.txt).
 * gameData.mjs is an ES module (its Oodle decoder uses top-level await), so it is loaded with import().
 */
function startIcons() {
  const log = logPath;
  icons = new Icons(async () => {
    if (!log) throw new Error('no game log');
    const data = (await import(pathToFileURL(join(__dirname, 'gameData.mjs')).href)) as typeof GameData;
    return data.openIconCache(join(app.getPath('userData'), 'icons'), gameDirFromLog(log));
  }, push);
}

/** A native Yes/Cancel box; true when the user picks `ok`. */
async function confirm(message: string, detail: string, ok: string): Promise<boolean> {
  const r = await dialog.showMessageBox(win!, { type: 'question', message, detail, buttons: [ok, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true });
  return r.response === 0;
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined);
/** Paths in notices start at the home folder, so a screenshot doesn't show the Windows user name. */
const tidy = (p: string) => p.replace(app.getPath('home'), '~');

/** Only the app's own page may call in. */
function handle(channel: string, fn: (arg: unknown) => unknown) {
  ipcMain.handle(channel, (e, arg: unknown) => {
    if (!e.senderFrame?.url.startsWith('file://')) throw new Error('refused');
    return fn(arg);
  });
}

function registerIpc() {
  handle('state:get', () => view());
  // Large and the same until a game patch, so it isn't part of every state.
  handle('tree:map', () => icons?.treeMap ?? null);
  handle('tree:art', async () => (await icons?.treeArt()) ?? null);
  handle('snapshot:paste', (code) => {
    const c = str(code, 4 * 1024 * 1024);
    return c ? bindSnapshot(c) : { error: 'not a valid PoB code' };
  });
  handle('snapshot:maxroll', async (url) => {
    try {
      return bindSnapshot(await fetchMaxrollCode(str(url, 200) ?? ''));
    } catch {
      return { error: MAXROLL_FAIL };
    }
  });
  handle('snapshot:sync', async () => {
    const text = await clipboard.readText();
    const r = text.length <= 4 * 1024 * 1024 && text.trim() ? bindSnapshot(text) : { error: '' };
    return 'error' in r ? { error: 'No PoB code on the clipboard: copy one in PoB2 (Generate) or poe.ninja first' } : r;
  });
  handle('pob:watch', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choose your saved PoB2 build',
      properties: ['openFile'],
      filters: [{ name: 'PoB build', extensions: ['xml'] }],
    });
    const p = r.filePaths[0];
    if (r.canceled || !p) return;
    settings.pobFile = p;
    store.save('settings', settings);
    await watchPob(p);
    push();
  });
  handle('pob:unwatch', async () => {
    delete settings.pobFile;
    store.save('settings', settings);
    await watchPob(undefined);
    push();
  });
  handle('guide:load', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choose the Mobalytics guide (.zip or .build files)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Mobalytics guide', extensions: ['zip', 'build'] }],
    });
    if (r.canceled || !r.filePaths.length) return {};
    let skipped: string[] = [];
    try {
      const files = await collectBuildFiles(r.filePaths, (p) => readFile(p));
      const imported = await importGuide(files, join(app.getPath('userData'), 'guides'));
      const { key } = imported;
      skipped = imported.skipped;
      settings.guidePick = { key, loadedFile: logState.loadedGuideFile };
      settings.guideLoadedAt = { ...settings.guideLoadedAt, [key]: new Date().toISOString() };
      delete settings.stagePick;
      store.save('settings', settings);
    } catch (e) {
      return { error: e instanceof Error && /zip file|no valid/.test(e.message) ? e.message : "Couldn't load that guide" };
    }
    await reloadGuides();
    push();
    return skipped.length ? { loaded: true, error: `Loaded, but skipped (not valid .build files): ${skipped.join(', ')}` } : { loaded: true };
  });
  handle('character:clear', async () => {
    const ignored = !!settings.notMine?.length;
    if (!snapshot() && !settings.pobFile && !ignored) return;
    const detail = `The saved character is forgotten and the PoB file is no longer watched.${ignored ? ' Characters you marked "Not me" can show up again.' : ''} Settings and guides stay.`;
    if (!(await confirm('Clear the character?', detail, 'Clear'))) return;
    forgetShownSnapshot(snapshots, logState.active);
    store.save('snapshots', snapshots);
    delete settings.pobFile;
    delete settings.notMine;
    store.save('settings', settings);
    await watchPob(undefined);
    if (ignored) await followLog(logPath, true);
    push();
  });
  handle('character:notMe', async () => {
    const name = logState.active;
    if (name === undefined) return;
    if (!(await confirm(`Is ${name} another player?`, 'The app ignores this character from now on and goes back to yours. Clear (next to Not me) undoes it.', 'Not me'))) return;
    settings.notMine = [...new Set([...(settings.notMine ?? []), name])];
    store.save('settings', settings);
    await followLog(logPath, true);
    moveSnapshot(snapshots, name, logState.active ?? '');
    store.save('snapshots', snapshots);
    push();
  });
  handle('guide:clear', async () => {
    const guide = pickGuide(guides, logState.loadedGuideFile, settings.guidePick);
    if (!guide || !importedKeys.has(guide.key)) return;
    if (!(await confirm(`Remove guide ${guide.title}?`, "The app's copy of this guide is deleted. Load the .build zip again to get it back.", 'Remove'))) return;
    await removeImportedGuide(guide.key, join(app.getPath('userData'), 'guides'));
    if (settings.guideLoadedAt) delete settings.guideLoadedAt[guide.key];
    if (settings.guidePick?.key === guide.key) delete settings.guidePick;
    delete settings.stagePick;
    store.save('settings', settings);
    await reloadGuides();
    push();
  });
  handle('report:preview', (description) => {
    const d = str(description, MAX_DESCRIPTION)?.trim();
    return d ? previewReport(d) : { error: 'Describe the problem first' };
  });
  handle('report:send', async () => {
    if (!previewed) return { error: 'Preview the report first' };
    const { url, paste } = reportLink(previewed);
    try {
      if (paste) clipboard.writeText(previewed.data);
      await shell.openExternal(url);
      return {};
    } catch {
      return { error: "Couldn't open the browser. Nothing was sent." };
    }
  });
  handle('update:act', () => updates.act());
  handle('update:check', () => updates.check(true));
  handle('update:toggle', async (on) => {
    settings.checkUpdates = on === true;
    store.save('settings', settings);
    if (settings.checkUpdates) await updates.check(false);
    else updates.disable();
    push();
  });
  handle('board:show', (arg) => {
    const { panel, all } = (arg ?? {}) as { panel?: unknown; all?: unknown };
    if (panel !== 'gems' && panel !== 'gear') return;
    settings.showAll = { ...settings.showAll, [panel]: all === true };
    store.save('settings', settings);
    push();
  });
  handle('stage:pick', (name) => {
    const s = str(name, 200);
    if (s !== undefined) settings.stagePick = { stage: s, act: logState.act };
    store.save('settings', settings);
    push();
  });
  handle('guide:pick', (key) => {
    const k = str(key, 2000);
    if (k !== undefined) settings.guidePick = { key: k, loadedFile: logState.loadedGuideFile };
    delete settings.stagePick;
    store.save('settings', settings);
    push();
  });
  handle('log:choose', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choose Client.txt',
      properties: ['openFile'],
      filters: [{ name: 'Game log', extensions: ['txt'] }],
    });
    const p = r.filePaths[0];
    if (r.canceled || !p) return;
    settings.logPath = p;
    store.save('settings', settings);
    await followLog(p);
    startIcons();
    push();
  });
}

function lockDown() {
  // No network from the window, no new windows, no navigation, no permissions.
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_e, wc) => {
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault());
  });
}

async function start() {
  lockDown();
  store = new Store(app.getPath('userData'));
  const obj = <T>(v: unknown, fb: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : fb);
  settings = obj(store.load('settings', {}), {} as Settings);
  settings.guideLoadedAt = Object.assign(Object.create(null), obj(settings.guideLoadedAt, {}));
  if (typeof settings.pobFile !== 'string') delete settings.pobFile;
  if (!Array.isArray(settings.notMine)) delete settings.notMine;
  snapshots = obj(store.load('snapshots', {}), { byChar: {} } as Snapshots);
  snapshots.byChar = Object.assign(Object.create(null), obj(snapshots.byChar, {}));
  registerIpc();

  // POE_LOG / POE_BUILDPLANNER point the app at fixtures when testing off Windows.
  await reloadGuides();
  let path = process.env.POE_LOG || settings.logPath;
  if (path && !(await realFs.exists(path))) path = undefined;
  path ??= await discoverClientLog(realFs, await steamPath());
  await followLog(path);
  // A missing file is still watched: `watchFile` sees it come back, and the read error shows as a notice.
  await watchPob(settings.pobFile);
  // Serves only PNGs the icon cache made (looked up by name or number), never a path from the URL.
  protocol.handle(ICON_SCHEME, async (req) => {
    const { host, pathname } = new URL(req.url);
    const name = decodeURIComponent(pathname.slice(1));
    const file = host === 'tree' ? await icons?.treePicture(name) : icons?.file(name);
    return file ? net.fetch(pathToFileURL(file).href) : new Response(null, { status: 404 });
  });
  startIcons();
  stateFile.schedule();

  win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'PoE2 Build Tracker',
    icon: join(__dirname, '..', 'renderer', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  // The age in the sync line moves on even when the log is quiet.
  setInterval(push, 60_000);
  await win.loadFile(join(__dirname, '..', 'renderer', 'index.html'));
  autoUpdater.logger = null;
  // electron-updater sends a per-install random id (for staged rollouts, unused here): send a fixed one instead.
  autoUpdater.requestHeaders = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' };
  void updates.check(false);
  setInterval(() => void updates.check(false), UPDATE_EVERY_MS);
}

protocol.registerSchemesAsPrivileged([{ scheme: ICON_SCHEME, privileges: { standard: true, secure: true } }]);
app.whenReady().then(start);
app.on('before-quit', () => {
  saveLog(true);
  // Quit before start-up finished: nothing is loaded to export yet.
  if (win) stateFile.flush();
  void watchPob(undefined);
});
app.on('window-all-closed', () => app.quit());
