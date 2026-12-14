import { app, BrowserWindow, clipboard, dialog, ipcMain, session } from 'electron';
import { execFile } from 'node:child_process';
import { unwatchFile, watch, watchFile, type FSWatcher } from 'node:fs';
import { access, readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PobCodeError, parseCharacterInput } from '../core/pobCode';
import { groupGuides } from '../core/buildGuide';
import { createLogState } from '../core/clientLog';
import { pickGuide, pickStage } from '../core/stage';
import type { CharacterSnapshot, Guide, LogState } from '../core/types';
import { buildViewModel, type ViewModel } from '../renderer/view';
import { LogTailer, readFromFile, restoreLogState } from './logTail';
import { collectBuildFiles, importGuide } from './guideImport';
import { MAXROLL_FAIL, fetchMaxrollCode } from './maxroll';
import { PobWatcher } from './pobWatch';
import { buildPlannerDir, discoverClientLog, parseRegQuery, type Fs } from './paths';
import { Store } from './store';

interface Settings {
  logPath?: string;
  guidePick?: { key: string; loadedFile: string | undefined };
  stagePick?: { stage: string; act: number | undefined };
  /** A saved PoB2 build the app re-reads on every save. */
  pobFile?: string;
  /** When each imported guide was loaded, by guide key. */
  guideLoadedAt?: Record<string, string>;
}
/** Snapshots are bound to the game's active character at paste time ('' when there is no log). */
interface Snapshots { byChar: Record<string, CharacterSnapshot>; last?: string }
interface SavedLog { path: string; offset: number; state: LogState }

const MAX_BUILD_FILE = 5 * 1024 * 1024;
const MAX_POB_FILE = 4 * 1024 * 1024;
const POLL_MS = 2000;

let store: Store;
let settings: Settings;
let snapshots: Snapshots;
let guides: Guide[] = [];
let logPath: string | undefined;
let logState: LogState = createLogState();
let logError: string | undefined;
let tailer: LogTailer | undefined;
let watcher: FSWatcher | undefined;
let timer: NodeJS.Timeout | undefined;
let win: BrowserWindow | undefined;
let pobWatcher: PobWatcher | undefined;
let pobError: string | undefined;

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

/** Guides from the game's BuildPlanner folder and from `<userData>/guides` (imported with Load guide).
 *  Imported folders are named `guides/<folder>`, so their keys can't collide with BuildPlanner ones. */
async function loadGuides(roots: { dir: string; prefix: string }[]): Promise<void> {
  const files: { path: string; folder: string; content: string }[] = [];
  for (const { dir, prefix } of roots) {
    let names: string[];
    try {
      names = (await readdir(dir, { recursive: true })).filter((n) => /\.build$/i.test(n));
    } catch {
      continue;
    }
    for (const name of names) {
      const full = join(dir, name);
      const folder = prefix + dirname(name);
      try {
        // An oversized file is passed on empty, so it is listed as skipped rather than read.
        const content = (await stat(full)).size > MAX_BUILD_FILE ? '' : await readFile(full, 'utf8');
        files.push({ path: prefix + name, folder, content });
      } catch {
        files.push({ path: prefix + name, folder, content: '' });
      }
    }
  }
  // With no guide, the guide line in the window says what to do.
  guides = groupGuides(files);
}

const guideRoots = () => [
  { dir: process.env.POE_BUILDPLANNER || buildPlannerDir(app.getPath('documents')), prefix: '' },
  { dir: join(app.getPath('userData'), 'guides'), prefix: 'guides/' },
];
const reloadGuides = () => loadGuides(guideRoots());

function snapshot(): CharacterSnapshot | undefined {
  const { byChar, last } = snapshots;
  const active = logState.active ?? '';
  if (Object.hasOwn(byChar, active)) return byChar[active];
  return last !== undefined && Object.hasOwn(byChar, last) ? byChar[last] : undefined;
}

function view(): ViewModel & { logPath?: string; needsLog: boolean } {
  const guide = pickGuide(guides, logState.loadedGuideFile, settings.guidePick);
  const stage = guide?.stages.length ? pickStage(guide, logState.act, settings.stagePick) : undefined;
  const loadedAt = guide && settings.guideLoadedAt && Object.hasOwn(settings.guideLoadedAt, guide.key) ? settings.guideLoadedAt[guide.key] : undefined;
  const vm = buildViewModel(guide, stage, snapshot(), logPath ? logState : undefined, {
    guides,
    ...(settings.pobFile ? { pobFile: settings.pobFile } : {}),
    ...(loadedAt ? { guideLoadedAt: loadedAt } : {}),
  });
  const notices = [...(logError ? [logError] : []), ...(pobError ? [pobError] : []), ...vm.notices];
  return { ...vm, notices, ...(logPath ? { logPath } : {}), needsLog: !logPath };
}

function push() {
  win?.webContents.send('state:changed', view());
}

let saveAt = 0;
function saveLog(force = false) {
  if (!tailer || !logPath) return;
  if (!force && Date.now() - saveAt < 10_000) return;
  saveAt = Date.now();
  store.save('log', { path: logPath, offset: tailer.offset, state: logState } satisfies SavedLog);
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

async function followLog(path: string | undefined) {
  watcher?.close();
  watcher = undefined;
  clearInterval(timer);
  logPath = path;
  logState = createLogState();
  tailer = undefined;
  if (!path) return;
  const saved = store.load<SavedLog | undefined>('log', undefined);
  if (saved?.path === path && Number.isSafeInteger(saved.offset) && saved.offset >= 0 && saved.state?.chars) {
    logState = restoreLogState(saved.state);
    tailer = new LogTailer(path, readFromFile, saved.offset);
  } else {
    tailer = new LogTailer(path, readFromFile);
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

async function readPobFile(p: string): Promise<string> {
  if ((await stat(p)).size > MAX_POB_FILE) throw new Error('too large');
  return readFile(p, 'utf8');
}

/** Follows a saved PoB2 build: `watchFile` polls the file's stats, so PoB's save-by-replace is still seen. */
async function watchPob(path: string | undefined) {
  if (pobWatcher) {
    unwatchFile(pobWatcher.path);
    pobWatcher.close();
  }
  pobWatcher = undefined;
  pobError = undefined;
  if (!path) return;
  const w = new PobWatcher(
    path,
    readPobFile,
    (snap) => {
      pobError = undefined;
      bindParsed(snap);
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
  handle('guide:load', async () => {
    const r = await dialog.showOpenDialog(win!, {
      title: 'Choose the Mobalytics guide (.zip or .build files)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Mobalytics guide', extensions: ['zip', 'build'] }],
    });
    if (r.canceled || !r.filePaths.length) return {};
    try {
      const files = await collectBuildFiles(r.filePaths, (p) => readFile(p));
      const { key } = await importGuide(files, join(app.getPath('userData'), 'guides'));
      settings.guidePick = { key, loadedFile: logState.loadedGuideFile };
      settings.guideLoadedAt = { ...settings.guideLoadedAt, [key]: new Date().toISOString() };
      delete settings.stagePick;
      store.save('settings', settings);
    } catch (e) {
      return { error: e instanceof Error && /zip file|no valid/.test(e.message) ? e.message : "Couldn't load that guide" };
    }
    await reloadGuides();
    push();
    return { loaded: true };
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
  snapshots = obj(store.load('snapshots', {}), { byChar: {} } as Snapshots);
  snapshots.byChar = Object.assign(Object.create(null), obj(snapshots.byChar, {}));
  registerIpc();

  // POE_LOG / POE_BUILDPLANNER point the app at fixtures when testing off Windows.
  await reloadGuides();
  let path = process.env.POE_LOG || settings.logPath;
  if (path && !(await realFs.exists(path))) path = undefined;
  path ??= await discoverClientLog(realFs, await steamPath());
  await followLog(path);
  if (settings.pobFile && (await realFs.exists(settings.pobFile))) await watchPob(settings.pobFile);

  win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'PoE2 Build Tracker',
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
}

app.whenReady().then(start);
app.on('before-quit', () => {
  saveLog(true);
  void watchPob(undefined);
});
app.on('window-all-closed', () => app.quit());
