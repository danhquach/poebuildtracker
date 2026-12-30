import { lowMods } from '../core/compare';
import type { UpdateState } from '../main/autoUpdate';
import { guideTitle, skillNotes, supportText, updateBanner } from './format';
import type { ViewModel } from './view';

type VM = ViewModel & { logPath?: string; needsLog: boolean; watching: boolean; appVersion: string; checkUpdates: boolean; update?: UpdateState; hasCharacter: boolean; guideImported: boolean; logCharacter?: string };
interface Api {
  get(): Promise<VM>;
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

  $('stages').replaceChildren(...vm.stageTabs.map((name) => {
    const b = el('button', undefined, name);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(name === vm.stage));
    b.onclick = () => void api.pickStage(name);
    return b;
  }));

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

  renderGems(vm);
  renderGear(vm);

  $('next-stage').textContent = vm.stage ? `(${vm.stage})` : '';
  const next = $('next');
  next.replaceChildren(...vm.nextSteps.map((s) => {
    const li = el('li', s.later ? 'later' : undefined);
    const body = el('div', undefined, s.text);
    if (s.detail) body.append(el('span', 'detail', s.detail));
    if (s.have) {
      body.append(el('span', 'mods-label have', 'have:'));
      const ul = el('ul', 'mods have');
      ul.append(...s.have.map((m) => el('li', undefined, m)));
      body.append(ul);
    }
    if (s.low) {
      body.append(el('span', 'mods-label low', 'below the guide:'));
      const ul = el('ul', 'mods low');
      ul.append(...s.low.map((m) => el('li', undefined, m)));
      body.append(ul);
    }
    if (s.mods) {
      body.append(el('span', 'mods-label', `${s.mods.label}:`));
      const ul = el('ul', 'mods');
      ul.append(...s.mods.list.map((m) => el('li', undefined, m)));
      body.append(ul);
    }
    li.append(body);
    return li;
  }));
  if (!vm.nextSteps.length) {
    const done = vm.gems.length ? 'Nothing missing for this stage' : 'Paste a PoB code to see what to do next';
    next.replaceChildren(el('li', vm.gems.length ? 'done' : 'empty', done));
  }

  $('passives').textContent = vm.passivesLine;
  $('notices').replaceChildren(...vm.notices.map((n) => el('li', undefined, n)));
}

function renderGems(vm: VM) {
  const list = $('gems');
  if (!vm.gems.length) {
    list.replaceChildren(el('li', 'empty', vm.warning === 'class-mismatch' ? 'Not compared: the code is for another character' : 'No character yet'));
    return;
  }
  list.replaceChildren(...vm.gems.map((g) => {
    const li = el('li', g.status);
    const row = el('div', 'skill');
    row.append(el('span', 'mark', MARK[g.status]), ...icon(g.icon), g.name);
    row.append(...skillNotes(g).map((n) => el('span', 'note', `· ${n}`)));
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
  }));
}

function renderGear(vm: VM) {
  const body = $('gear');
  if (!vm.gear.length) {
    const td = el('td', 'empty', vm.gems.length ? 'The guide lists no gear for this stage' : 'No character yet');
    td.colSpan = 4;
    const tr = el('tr');
    tr.append(td);
    body.replaceChildren(tr);
    return;
  }
  body.replaceChildren(...vm.gear.map((r) => {
    const tr = el('tr', r.next ? 'next-item' : undefined);
    const slot = el('td', undefined, r.slot);
    if (r.next) slot.append(el('span', 'tag', '← next'));
    const want = el('td');
    want.append(withIcon(r.wantIcon, r.want || 'any'));
    const have = el('td', r.have ? (r.baseMatch ? 's-have' : undefined) : 'dim');
    have.append(withIcon(r.haveIcon, r.have ?? 'empty'));
    if (r.from) have.append(el('span', 'note', `in ${r.from}`));
    const low = new Set(lowMods(r));
    // Hover any row for its mods: rows at 50% or more have no next step to list them.
    tr.title = [...(r.baseMatch ? ['Right base'] : []), ...r.matched.map((m) => `${low.has(m) ? '↓' : '✓'} ${m}`), ...r.missing.map((m) => `✗ ${m}`)].join('\n');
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
    return tr;
  }));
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
