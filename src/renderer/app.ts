import type { UpdateState } from '../main/autoUpdate';
import { elsewhereNote, gearDone, gearNotes, gemDone, keepPlace, modState, split, splitSteps, stepSummary } from './board';
import { groupText } from '../core/passives';
import { guideTitle, skillNotes, supportText, updateBanner } from './format';
import { TreeMapView, nodeStatuses } from './treeMap';
import type { TreeArt, TreeMap } from '../core/treeMap';
import type { StepView, ViewModel } from './view';

type VM = ViewModel & { logPath?: string; needsLog: boolean; watching: boolean; appVersion: string; checkUpdates: boolean; update?: UpdateState; hasCharacter: boolean; guideImported: boolean; logCharacter?: string; showAll: { gems: boolean; gear: boolean }; mapState: 'loading' | 'ready' | 'failed' };
interface Api {
  get(): Promise<VM>;
  treeMap(): Promise<TreeMap | null>;
  treeArt(): Promise<TreeArt | null>;
  paste(code: string): Promise<VM | { error: string }>;
  maxroll(url: string): Promise<VM | { error: string }>;
  pickStage(name: string): Promise<void>;
  pickGuide(key: string): Promise<void>;
  chooseLog(): Promise<void>;
  sync(): Promise<VM | { error: string }>;
  watchPob(): Promise<void>;
  unwatchPob(): Promise<void>;
  clearCharacter(): Promise<void>;
  notMe(): Promise<void>;
  clearGuide(): Promise<void>;
  updateAction(): Promise<void>;
  checkUpdatesNow(): Promise<void>;
  setUpdates(on: boolean): Promise<void>;
  setShowAll(panel: 'gems' | 'gear', all: boolean): Promise<void>;
  loadGuide(): Promise<{ error?: string; loaded?: boolean }>;
  previewReport(description: string): Promise<{ title: string; data: string; paste: boolean } | { error: string }>;
  sendReport(): Promise<{ error?: string }>;
  onChange(cb: (vm: VM) => void): void;
}
const api = (window as unknown as { api: Api }).api;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Builds an element with text only: guide and log text never becomes HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The game's own art for a row, or nothing. Only icon URLs from the app's own scheme are used. */
function icon(url: string | undefined, cls = 'icon'): HTMLImageElement[] {
  if (!url?.startsWith('poe-icon://')) return [];
  const img = el('img', cls);
  img.src = url;
  img.alt = '';
  img.draggable = false;
  img.decoding = 'async';
  return [img];
}

/** Text with its icon beside it (the text wraps next to the icon, not under it). */
function withIcon(url: string | undefined, text: string): HTMLElement | string {
  const img = icon(url);
  if (!img.length) return text;
  const box = el('span', 'with-icon');
  box.append(...img, el('span', undefined, text));
  return box;
}

const MARK: Record<string, string> = { have: '✓', missing: '✗', elsewhere: '◐', upgrade: '↑', upcoming: '⏳' };

let lastHeader = '';

function render(vm: VM) {
  shown = vm;
  const header = $('header');
  header.textContent = vm.header || 'Waiting for the game log…';
  if (lastHeader && lastHeader !== vm.header) flash(header);
  lastHeader = vm.header;

  const guide = $<HTMLSelectElement>('guide');
  guide.replaceChildren(...vm.guides.map((g) => {
    const o = el('option', undefined, guideTitle(g.title));
    o.value = g.key;
    o.selected = g.key === vm.guideKey;
    return o;
  }));
  guide.disabled = vm.guides.length < 2;

  $('stages').replaceChildren(...stageButtons(vm, 'stage'));

  $('sync').textContent = vm.syncLine;
  $('guide-line').textContent = vm.guideLine;
  const u = updateBanner(vm.update, vm.appVersion);
  $('update').hidden = !u;
  $('update-text').textContent = u?.text ?? '';
  $('update-dl').hidden = !u?.button;
  $('update-dl').textContent = u?.button ?? '';
  $<HTMLButtonElement>('check-now').disabled = vm.update?.state === 'checking' || vm.update?.state === 'downloading';
  $<HTMLInputElement>('check-updates').checked = vm.checkUpdates;
  $('app-version').textContent = `v${vm.appVersion}`;
  $('watch-pob').textContent = vm.watching ? 'Stop watching' : 'Watch PoB file';
  watching = vm.watching;
  // The watch tip has done its job once a file is watched.
  if (vm.watching && $('sync-error').classList.contains('note')) $('sync-error').hidden = true;
  const warning = $('warning');
  warning.hidden = !vm.warningText;
  warning.textContent = vm.warningText ?? '';
  $('choose-log').hidden = !vm.needsLog;
  $('clear-char').hidden = !vm.hasCharacter && !vm.watching;
  $('not-me').hidden = vm.logCharacter === undefined;
  $('clear-guide').hidden = !vm.guideImported;

  keepPlace(document, () => {
    renderGems(vm);
    renderGear(vm);
    renderSteps(vm);
    renderPassives(vm);
  });

  $('notices').replaceChildren(...vm.notices.map((n) => el('li', undefined, n)));
}

// ---- the board: what is open or folded lives here, so a live update doesn't change it ----
/** Open folds and gear rows, by key. */
const open = new Set<string>();
let shown: VM | undefined;

function redraw() {
  if (shown) render(shown);
}

/** A button that opens and closes what follows it. `key` also brings the focus back after a redraw. */
function toggleButton(key: string, cls: string, text: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  b.dataset.key = key;
  b.setAttribute('aria-expanded', String(open.has(key)));
  return b;
}
function toggleOpen(key: string) {
  if (!open.delete(key)) open.add(key);
  redraw();
}
function foldButton(key: string, text: string): HTMLButtonElement {
  const b = toggleButton(key, 'fold', text);
  b.onclick = () => toggleOpen(key);
  return b;
}

/** The panel's "3 to do" and its To do / All switch. The choice is kept in the app's settings. */
function renderHead<T>(vm: VM, which: 'gems' | 'gear', rows: T[], done: (row: T) => boolean) {
  const open = split(rows, done).todo.length;
  $(`${which}-count`).textContent = rows.length ? `· ${open ? `${open} to do` : 'all done'}` : '';
  const box = $(`${which}-show`);
  box.hidden = !rows.length;
  box.replaceChildren(...([['To do', false], ['All', true]] as const).map(([text, all]) => {
    const b = el('button', undefined, text);
    b.type = 'button';
    b.dataset.key = `${which}-${text}`;
    b.setAttribute('aria-pressed', String(vm.showAll[which] === all));
    b.onclick = () => void api.setShowAll(which, all);
    return b;
  }));
}

/** To do: the open rows, then the complete ones behind one line. All: every row, in the guide's order. */
function foldedRows<T>(vm: VM, which: 'gems' | 'gear', rows: T[], done: (row: T) => boolean, draw: (row: T) => HTMLElement[], line: (fold: HTMLElement) => HTMLElement): HTMLElement[] {
  if (vm.showAll[which]) return rows.flatMap(draw);
  const { todo, complete } = split(rows, done);
  const key = `${which}-complete`;
  return [
    ...todo.flatMap(draw),
    ...(complete.length ? [line(foldButton(key, `${complete.length} complete`))] : []),
    ...(open.has(key) ? complete.flatMap(draw) : []),
  ];
}

function renderGems(vm: VM) {
  const list = $('gems');
  renderHead(vm, 'gems', vm.gems, gemDone);
  if (!vm.gems.length) {
    list.replaceChildren(el('li', 'empty', vm.warning === 'class-mismatch' ? 'Not compared: the code is for another character' : 'No character yet'));
    return;
  }
  list.replaceChildren(...foldedRows(vm, 'gems', vm.gems, gemDone, (g) => [gemRow(g)], (fold) => {
    const li = el('li', 'fold-line');
    li.append(fold);
    return li;
  }));
}

function gemRow(g: VM['gems'][number]): HTMLElement {
  const li = el('li', g.status);
  const row = el('div', 'skill');
  row.append(el('span', 'mark', MARK[g.status]), ...icon(g.icon), g.name);
  li.dataset.row = `gem:${g.skill}`;
  li.tabIndex = -1;
  const note = elsewhereNote(g);
  row.append(...[...skillNotes(g), ...(note ? [note] : [])].map((n) => el('span', 'note', `· ${n}`)));
  li.append(row);
  if (g.supports.length) {
    const sup = el('ul', 'supports');
    sup.append(...g.supports.map((s) => {
      const si = el('li', s.status);
      const { name, title } = supportText(s);
      si.append(el('span', 'mark', MARK[s.status]), ...icon(s.icon, 'icon small'), name);
      si.title = title;
      return si;
    }));
    li.append(sup);
  }
  return li;
}

/** A table row with one cell across the whole gear table. */
function wideRow(cls: string | undefined, ...content: (Node | string)[]): HTMLTableRowElement {
  const tr = el('tr', cls);
  const td = el('td');
  td.colSpan = 4;
  td.append(...content);
  tr.append(td);
  return tr;
}

function renderGear(vm: VM) {
  const body = $('gear');
  renderHead(vm, 'gear', vm.gear, gearDone);
  if (!vm.gear.length) {
    body.replaceChildren(wideRow('empty', vm.gems.length ? 'The guide lists no gear for this stage' : 'No character yet'));
    return;
  }
  body.replaceChildren(...foldedRows(vm, 'gear', vm.gear, gearDone, gearRow, (fold) => wideRow('fold-line', fold)));
}

/** The row, and its mods under it when open. */
function gearRow(r: VM['gear'][number]): HTMLElement[] {
  const key = `gear:${r.slot}`;
  const tr = el('tr', r.next ? 'gear-row next-item' : 'gear-row');
  // The whole row takes the click; the button is there for the keyboard and screen readers (its click bubbles up).
  tr.onclick = () => toggleOpen(key);
  const slot = el('td');
  const button = toggleButton(key, 'slot', r.slot);
  button.dataset.row = key;
  slot.append(button);
  if (r.next) slot.append(el('span', 'tag', '← next'));
  const want = el('td');
  want.append(withIcon(r.wantIcon, r.want || 'any'));
  const have = el('td', r.have ? (r.baseMatch ? 's-have' : undefined) : 'dim');
  have.append(withIcon(r.haveIcon, r.have ?? 'empty'));
  if (r.from) have.append(el('span', 'note', `in ${r.from}`));
  const pct = el('td', 'num');
  if (r.upcoming !== undefined) pct.append(el('span', 's-upcoming', `⏳ Lv ${r.upcoming}`));
  else {
    pct.append(el('span', 'pct', r.baseMatch && r.pct === 0 ? 'base ✓' : `${r.pct}%`));
    const bar = el('span', 'bar');
    const fill = el('i');
    fill.style.width = `${Math.max(0, Math.min(100, r.pct))}%`;
    bar.append(fill);
    pct.append(bar);
  }
  tr.append(slot, want, have, pct);
  return open.has(key) ? [tr, wideRow('gear-detail', ...gearDetail(r))] : [tr];
}

/** Each guide mod with the item's own line next to it. */
function gearDetail(r: VM['gear'][number]): HTMLElement[] {
  const notes = gearNotes(r);
  const out: HTMLElement[] = notes.length ? [el('p', 'dim', notes.join(' · '))] : [];
  if (!r.mods.length) return out;
  const table = el('table', 'mod-table');
  const head = el('tr');
  for (const h of ['Guide mod', 'Yours', 'Match']) {
    const th = el('th', undefined, h);
    th.scope = 'col';
    head.append(th);
  }
  table.append(head, ...r.mods.map((m) => {
    const { cls, mark, label } = modState(m);
    const row = el('tr', cls);
    const glyph = el('span', 'mark', mark);
    glyph.setAttribute('role', 'img');
    glyph.setAttribute('aria-label', label);
    const guide = el('td');
    guide.append(glyph, m.guide);
    row.append(guide, el('td', undefined, m.yours === undefined ? 'missing' : `${m.yours}${m.estimated ? ' (estimated)' : ''}`), el('td', 'num', `${m.pct}%`));
    return row;
  }));
  return [...out, table];
}

function renderSteps(vm: VM) {
  $('next-stage').textContent = vm.stage ? `(${vm.stage})` : '';
  const { top, more, later } = splitSteps(vm.nextSteps);
  const fold = (key: string, text: string, steps: StepView[]) => {
    if (!steps.length) return [];
    const li = el('li', 'fold-line');
    li.append(foldButton(key, text));
    return [li, ...(open.has(key) ? steps.map(stepRow) : [])];
  };
  const none = vm.gems.length ? (later.length ? 'Nothing to do right now' : 'Nothing missing for this stage') : 'Paste a PoB code to see what to do next';
  $('next').replaceChildren(
    ...top.map(stepRow),
    // Passive steps come from the log alone: without a character, the rest is still unknown.
    ...(top.length && (vm.gems.length || vm.warning) ? [] : [el('li', vm.gems.length ? 'done' : 'empty', none)]),
    ...fold('steps-more', `${more.length} more`, more),
    ...fold('steps-later', `Later (${later.length})`, later),
  );
}

/** One step. A click leads to its row in the Gems or Gear panel, which lists the mods or supports. */
function stepRow(s: StepView): HTMLElement {
  const li = el('li', s.later ? 'later' : undefined);
  const body = el('div');
  const { goto } = s;
  if (goto) {
    const b = el('button', 'step', s.text);
    b.type = 'button';
    // Without the "(33%)", which changes with the item.
    b.dataset.key = `step:${goto}:${s.text.split(' (')[0]}`;
    b.onclick = () => showRow(goto);
    body.append(b);
  } else body.append(s.text);
  const summary = stepSummary(s);
  if (summary) body.append(el('span', 'detail', summary));
  li.append(body);
  return li;
}

// ---- passives: lists and the tree map ----
const passivesBox = $<HTMLDialogElement>('passives-box');
let treeMap: TreeMapView | undefined;
let mapLoaded = false;
/** The node each row showed last: another click goes to the next one of the same name. */
const rowAt = new Map<string, number>();

function stageButtons(vm: VM, key: string): HTMLElement[] {
  return vm.stageTabs.map((name) => {
    const b = el('button', undefined, name);
    b.type = 'button';
    b.dataset.key = `${key}:${name}`;
    b.setAttribute('aria-pressed', String(name === vm.stage));
    b.onclick = () => void api.pickStage(name);
    return b;
  });
}

function renderPassives(vm: VM) {
  $('passives').textContent = vm.passivesLine;
  $('passives-open').hidden = !vm.passives;
  if (!vm.passives) return passivesBox.close();
  const { note, lists, compared } = vm.passives;
  $('passives-stages').replaceChildren(...stageButtons(vm, 'passives'));
  $('passives-note').hidden = !note;
  $('passives-note').textContent = note ?? '';
  const box = $('passives-lists');
  const top = box.scrollTop;
  box.replaceChildren(...lists.map((l) => {
    const section = el('section', l.status);
    const rows = el('ul');
    rows.append(...l.rows.map((r) => {
      const li = el('li');
      const b = el('button', undefined, groupText(r));
      b.type = 'button';
      const key = `passive:${l.status}:${r.name ?? ''}`;
      b.dataset.key = key;
      b.disabled = vm.mapState !== 'ready';
      b.onclick = () => {
        const next = ((rowAt.get(key) ?? -1) + 1) % r.ids.length;
        rowAt.set(key, next);
        treeMap?.show(r.ids[next]!);
      };
      b.onfocus = () => treeMap?.select(r.ids[Math.max(0, rowAt.get(key) ?? 0) % r.ids.length]);
      li.append(b);
      return li;
    }));
    section.append(el('h3', undefined, `${l.title} (${l.count})`), el('p', 'dim', l.hint), rows);
    return section;
  }), ...(lists.length || !compared || note ? [] : [el('p', undefined, 'Every guide passive of this stage is taken, and none is off the guide.')]));
  box.scrollTop = top;
  if (passivesBox.open) void renderMap(vm);
}

async function renderMap(vm: VM) {
  $('tree-off').hidden = vm.mapState === 'ready';
  $('tree-off').textContent = vm.mapState === 'loading' ? 'Reading the passive tree from the game files…' : "The map is off: couldn't read the passive tree from the game files. The lists still work.";
  if (vm.mapState !== 'ready' || !vm.passives) return;
  treeMap ??= new TreeMapView($<HTMLCanvasElement>('tree-canvas'), (text) => ($('tree-status').textContent = text ?? ''));
  treeMap.update(nodeStatuses(vm.passives));
  if (mapLoaded) return;
  mapLoaded = true;
  const map = await api.treeMap();
  if (!map) return void (mapLoaded = false);
  treeMap.setMap(map);
  treeMap.home();
  // The map is up without waiting for this; with no art it stays plain.
  const art = await api.treeArt().catch(() => null);
  if (art) treeMap.setArt(art);
}

function openPassives() {
  if (!shown?.passives || passivesBox.open) return;
  passivesBox.showModal();
  void renderMap(shown);
  treeMap?.home();
}
$('passives-open').onclick = openPassives;
$('passives-close').onclick = () => passivesBox.close();
$('tree-home').onclick = () => treeMap?.home();
$('tree-in').onclick = () => treeMap?.zoom(1.3);
$('tree-out').onclick = () => treeMap?.zoom(1 / 1.3);

/** Opens, scrolls to and focuses the row a step is about. */
function showRow(row: string) {
  if (row === 'passives') return openPassives();
  const find = () => [...document.querySelectorAll<HTMLElement>('[data-row]')].find((e) => e.dataset.row === row);
  if (row.startsWith('gear:')) open.add(row);
  else if (find()) return point(find()!);
  redraw();
  if (!find()) {
    open.add(row.startsWith('gear:') ? 'gear-complete' : 'gems-complete');
    redraw();
  }
  const target = find();
  if (target) point(target);
}
function point(target: HTMLElement) {
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center' });
  flash(target.closest('tr') ?? target);
}

function flash(e: HTMLElement) {
  e.classList.remove('flash');
  void e.offsetWidth;
  e.classList.add('flash');
}

// ---- paste drawer ----
const drawer = $('paste');
const toggle = $<HTMLButtonElement>('paste-toggle');
const err = $('paste-error');
function openDrawer(open: boolean) {
  drawer.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  err.hidden = true;
  if (open) $<HTMLTextAreaElement>('code').focus();
}
toggle.onclick = () => openDrawer(drawer.hidden !== false);
$('paste-cancel').onclick = () => openDrawer(false);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !drawer.hidden) openDrawer(false);
});

async function submit(form: HTMLFormElement, run: () => Promise<VM | { error: string }>) {
  const buttons = [...form.querySelectorAll('button')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    const r = await run();
    if ('error' in r) {
      err.textContent = r.error;
      err.hidden = false;
    } else {
      render(r);
      $<HTMLTextAreaElement>('code').value = '';
      $<HTMLInputElement>('maxroll').value = '';
      openDrawer(false);
      flash($('sync'));
    }
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
const pasteForm = $<HTMLFormElement>('paste-form');
pasteForm.onsubmit = (e) => {
  e.preventDefault();
  void submit(pasteForm, () => api.paste($<HTMLTextAreaElement>('code').value));
};
$('code').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) pasteForm.requestSubmit();
});
const maxrollForm = $<HTMLFormElement>('maxroll-form');
maxrollForm.onsubmit = (e) => {
  e.preventDefault();
  void submit(maxrollForm, () => api.maxroll($<HTMLInputElement>('maxroll').value));
};

$<HTMLSelectElement>('guide').onchange = (e) => void api.pickGuide((e.target as HTMLSelectElement).value);
$('choose-log').onclick = () => void api.chooseLog();
$('update-dl').onclick = () => void api.updateAction();
$('clear-char').onclick = () => void api.clearCharacter();
$('not-me').onclick = () => void api.notMe();
$('clear-guide').onclick = () => void api.clearGuide();
$('check-now').onclick = () => void api.checkUpdatesNow();
$<HTMLInputElement>('check-updates').onchange = (e) => void api.setUpdates((e.target as HTMLInputElement).checked);
let watching = false;
$('watch-pob').onclick = () => void (watching ? api.unwatchPob() : api.watchPob());

/** Runs a button's action with the button disabled; an error goes to that row's alert. */
async function action(button: HTMLButtonElement, errId: string, flashId: string, run: () => Promise<{ error?: string; loaded?: boolean } | VM>) {
  const out = $(errId);
  button.disabled = true;
  try {
    const r = await run();
    out.hidden = !('error' in r && r.error);
    out.classList.toggle('note', 'loaded' in r && !!r.loaded);
    out.textContent = 'error' in r && r.error ? r.error : '';
    if ('syncLine' in r) render(r);
    if ('syncLine' in r || ('loaded' in r && r.loaded)) flash($(flashId));
  } finally {
    button.disabled = false;
  }
}
const syncBtn = $<HTMLButtonElement>('sync-btn');
const WATCH_TIP = 'Tip: Watch your PoB2 build file and every PoB2 save syncs automatically.';
syncBtn.onclick = () =>
  void action(syncBtn, 'sync-error', 'sync', async () => {
    const r = await api.sync();
    // A manual sync with no file watched: point at the hands-free way, shown as a note.
    return 'syncLine' in r && !r.watching ? { ...r, error: WATCH_TIP, loaded: true } : r;
  });
const loadBtn = $<HTMLButtonElement>('load-guide');
loadBtn.onclick = () => void action(loadBtn, 'guide-error', 'guide-line', () => api.loadGuide());

// ---- report a problem ----
const reportBox = $<HTMLDialogElement>('report');
const reportText = $<HTMLTextAreaElement>('report-text');
function reportError(text?: string) {
  $('report-error').textContent = text ?? '';
  $('report-error').hidden = !text;
}
/** Back to the description: what was previewed no longer stands. */
function resetReport() {
  $('report-out').hidden = true;
  $('report-send').hidden = true;
  $('report-done').hidden = true;
  reportError();
}
$('report-open').onclick = () => {
  resetReport();
  reportBox.showModal();
  reportText.focus();
};
$('report-close').onclick = () => reportBox.close();
reportText.oninput = resetReport;
$('report-form').onsubmit = async (e) => {
  e.preventDefault();
  resetReport();
  const asked = reportText.value;
  const r = await api.previewReport(asked);
  // Edited while the preview was made: it is out of date.
  if (reportText.value !== asked) return;
  if ('error' in r) return reportError(r.error);
  $('report-title').textContent = r.title;
  $('report-data').textContent = r.data;
  $('report-paste').hidden = !r.paste;
  $('report-send').textContent = r.paste ? 'Copy report and open GitHub' : 'Open GitHub';
  $('report-out').hidden = false;
  $('report-send').hidden = false;
  $('report-send').focus();
};
$('report-send').onclick = async () => {
  const pasted = !$('report-paste').hidden;
  const r = await api.sendReport();
  reportError(r.error);
  $('report-done').hidden = !!r.error;
  $('report-done').textContent = r.error ? '' : `GitHub is open in your browser. ${pasted ? 'Paste the report into the Report box, then submit.' : 'Check the report, then submit.'}`;
};

api.onChange(render);
void api.get().then(render);
