import { open } from 'node:fs/promises';
import { applyLogLines, createLogState } from '../core/clientLog';
import type { LogState } from '../core/types';

const MAX_LINE = 64 * 1024;

/** Reads the file from `offset`. `size` is the offset to read from next time; below `offset` means the file shrank. */
export type ReadFrom = (path: string, offset: number) => Promise<{ text: string; size: number }>;

/**
 * Follows the game log: one full scan, then only what was appended.
 * - A file smaller than the stored offset was cleared or rotated: the state is rebuilt from 0.
 * - A half-written last line is kept in `carry` until its newline arrives, so it's applied exactly once.
 */
export class LogTailer {
  offset: number;
  private carry = '';

  constructor(readonly path: string, private readonly readFrom: ReadFrom, offset = 0, private readonly fresh: () => LogState = createLogState) {
    this.offset = offset;
  }

  async poll(state: LogState): Promise<LogState> {
    for (;;) {
      let r = await this.readFrom(this.path, this.offset);
      if (r.size < this.offset) {
        this.offset = 0;
        this.carry = '';
        state = this.fresh();
        r = await this.readFrom(this.path, 0);
      }
      if (r.size === this.offset) return state;
      this.offset = r.size;
      const lines = (this.carry + r.text).split('\n');
      this.carry = lines.pop()!;
      // A "line" this long isn't a game log line: drop it rather than hold the whole file in memory.
      if (this.carry.length > MAX_LINE) this.carry = '';
      applyLogLines(state, lines);
    }
  }
}

/** A log state read back from JSON: character names and passive ids go back into null-prototype maps (see createLogState). */
export function restoreLogState(saved: LogState): LogState {
  const { chars, passiveNames } = createLogState();
  return { ...saved, chars: Object.assign(chars, saved.chars), others: new Set(saved.others), passiveNames: Object.assign(passiveNames, saved.passiveNames) };
}

const CHUNK = 8 * 1024 * 1024;

/**
 * Reads at most 8 MB from `offset` (a long-played Client.txt can be hundreds of MB), cut after the last
 * newline so a UTF-8 character is never split. The returned `size` is where the next read starts.
 */
export const readFromFile: ReadFrom = async (path, offset) => {
  const fh = await open(path, 'r');
  try {
    const { size } = await fh.stat();
    if (size <= offset) return { text: '', size };
    const buf = Buffer.alloc(Math.min(CHUNK, size - offset));
    const { bytesRead } = await fh.read(buf, 0, buf.length, offset);
    const nl = buf.lastIndexOf(0x0a, bytesRead - 1);
    // No newline in a full chunk: one huge line, take it all rather than stall.
    const take = nl >= 0 ? nl + 1 : bytesRead === CHUNK ? bytesRead : 0;
    return { text: buf.toString('utf8', 0, take), size: offset + take };
  } finally {
    await fh.close();
  }
};
