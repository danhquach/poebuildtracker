import type { CharLogState, LogState } from './types';

const PREFIX = /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) \d+ [0-9a-f]+ \[\w+ Client \d+\] /;
const STAMP = /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d) /;

const AREA = /^Generating level (\d+) area "([^"]+)"/;
const SCENE = /^\[SCENE\] Set Source \[(.+)\]$/;
const LEVEL = /^: (\S+) \((\w+)\) is now level (\d+)$/;
const ALLOC = /^Successfully allocated passive skill id: (\S+), name: (.+)$/;
const UNALLOC = /^Successfully unallocated passive skill id: (\S+), name: (.+)$/;
const GUIDE = /^\[BuildPlanner\] Successfully loaded build 'file:(.+)'$/;

export function createLogState(): LogState {
  // Character names come from the log: a null-prototype map keeps a name like `__proto__` a plain key.
  return { chars: Object.create(null) };
}

/**
 * Reads allow-listed line types only; everything else (chat, paths, IPs) is skipped and never stored.
 * Mutates and returns `state`. Passive events apply to the active character (the latest to level up).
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
      if (zone !== '(null)' && zone !== '(unknown)' && !/^Act \d+$/.test(zone)) state.zone = zone;
    } else if ((m = LEVEL.exec(rest))) {
      const [, name, className, level] = m as unknown as [string, string, string, string];
      const c: CharLogState = (state.chars[name] ??= { name, className, level: 0, passives: new Set(), leveledAt: pre[1]! });
      c.className = className;
      c.level = Number(level);
      c.leveledAt = pre[1]!;
      state.active = name;
    } else if ((m = ALLOC.exec(rest))) {
      if (state.active) state.chars[state.active]?.passives.add(m[1]!);
    } else if ((m = UNALLOC.exec(rest))) {
      if (state.active) state.chars[state.active]?.passives.delete(m[1]!);
    } else if ((m = GUIDE.exec(rest))) {
      const p = m[1]!;
      state.loadedGuideFile = p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);
    }
  }
  return state;
}
