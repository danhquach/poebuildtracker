import type { CharLogState, LogState } from './types';

const PREFIX = /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) \d+ [0-9a-f]+ \[\w+ Client \d+\] /;
const STAMP = /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) /;

const AREA = /^Generating level (\d+) area "([^"]+)"/;
const SCENE = /^\[SCENE\] Set Source \[(.+)\]$/;
const LEVEL = /^: (\S+) \((\w+)\) is now level (\d+)$/;
const OTHER = /^: (\S+) has (?:joined|left) the area\.$/;
const ALLOC = /^Successfully allocated passive skill id: (\S+), name: (.+)$/;
const UNALLOC = /^Successfully unallocated passive skill id: (\S+), name: (.+)$/;
const GUIDE = /^\[BuildPlanner\] Successfully loaded build 'file:(.+)'$/;

export function createLogState(others: Iterable<string> = []): LogState {
  // Character names and passive ids come from the log: a null-prototype map keeps a name like `__proto__` a plain key.
  return { chars: Object.create(null), others: new Set(others), passiveNames: Object.create(null) };
}

/**
 * The game logs level-ups of everyone nearby. One play session has one own character, so without a visit to the
 * character screen another name is another player, unless that name has more of the log's passives (only your own
 * are logged): then the current pick was the wrong one.
 */
function isOtherPlayer(state: LogState, name: string): boolean {
  if (state.others.has(name)) return true;
  const cur = state.active !== undefined && state.active !== name ? state.chars[state.active] : undefined;
  if (!cur || state.atSelect) return false;
  return cur.passives.size > 0 && cur.passives.size >= (state.chars[name]?.passives.size ?? 0);
}

function setPassive(c: CharLogState, id: string, on: boolean) {
  c.passives[on ? 'add' : 'delete'](id);
  c.refunded[on ? 'delete' : 'add'](id);
}

function passiveEvent(state: LogState, id: string, name: string, on: boolean) {
  state.passiveNames[id] = name;
  const c = state.active === undefined ? undefined : state.chars[state.active];
  if (state.atSelect) (state.sinceSelect ??= []).push({ id, on, changed: !!c && c.passives.has(id) !== on });
  if (c) setPassive(c, id, on);
}

/** The character screen led to `to`, not to the character still active: the passive events since then were theirs. */
function moveEvents(events: NonNullable<LogState['sinceSelect']>, from: CharLogState | undefined, to: CharLogState) {
  for (const { id, on, changed } of [...events].reverse()) {
    if (!from || !changed) continue;
    from.passives[on ? 'delete' : 'add'](id);
    from.refunded.delete(id);
  }
  for (const { id, on } of events) setPassive(to, id, on);
}

/** Someone seen joining or leaving is never the player: drop them, and go back to the last own character. */
function markOther(state: LogState, name: string) {
  state.others.add(name);
  const other = state.chars[name];
  delete state.chars[name];
  if (state.active !== name) return;
  const last = Object.values(state.chars).sort((a, b) => (a.leveledAt < b.leveledAt ? 1 : -1))[0];
  if (!last) {
    delete state.active;
    return;
  }
  state.active = last.name;
  // Only the player's own passives are logged, so what was credited to the other player is theirs.
  for (const id of other?.passives ?? []) setPassive(last, id, true);
  for (const id of other?.refunded ?? []) setPassive(last, id, false);
}

/**
 * Reads allow-listed line types only; everything else (chat, paths, IPs) is skipped and never stored.
 * Mutates and returns `state`. Passive events apply to the active character (the latest own one to level up).
 */
export function applyLogLines(state: LogState, lines: string[]): LogState {
  for (const raw of lines) {
    const line = raw.replace(/\r$/, '');
    const stamp = STAMP.exec(line)?.[1];
    if (stamp && !state.firstSeen) state.firstSeen = stamp;
    const pre = PREFIX.exec(line);
    if (!pre) continue;
    const rest = line.slice(pre[0].length);
    let m: RegExpExecArray | null;
    if ((m = AREA.exec(rest))) {
      const act = /^G(\d+)_/.exec(m[2]!);
      if (act) state.act = Number(act[1]);
    } else if ((m = SCENE.exec(rest))) {
      const zone = m[1]!;
      if (zone === '(unknown)') state.atSelect = true;
      if (zone !== '(null)' && zone !== '(unknown)' && !/^Act \d+$/.test(zone)) state.zone = zone;
    } else if ((m = LEVEL.exec(rest))) {
      const [, name, className, level] = m as unknown as [string, string, string, string];
      if (isOtherPlayer(state, name)) continue;
      const known = state.chars[name];
      const c: CharLogState = (state.chars[name] ??= { name, className, level: 0, passives: new Set(), refunded: new Set(), whole: Number(level) === 2, leveledAt: pre[1]! });
      if (state.sinceSelect && state.active !== name) moveEvents(state.sinceSelect, state.active === undefined ? undefined : state.chars[state.active], c);
      delete state.atSelect;
      delete state.sinceSelect;
      // Levels gained without this log (another PC): passives can be missing from it too.
      if (known && Number(level) > known.level + 1) c.whole = false;
      c.className = className;
      c.level = Number(level);
      c.leveledAt = pre[1]!;
      state.active = name;
    } else if ((m = OTHER.exec(rest))) {
      markOther(state, m[1]!);
    } else if ((m = ALLOC.exec(rest))) {
      passiveEvent(state, m[1]!, m[2]!, true);
    } else if ((m = UNALLOC.exec(rest))) {
      passiveEvent(state, m[1]!, m[2]!, false);
    } else if ((m = GUIDE.exec(rest))) {
      const p = m[1]!;
      state.loadedGuideFile = p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);
    }
  }
  return state;
}
