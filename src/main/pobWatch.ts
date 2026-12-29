import { PobCodeError, parseCharacterInput } from '../core/pobCode';
import type { CharacterSnapshot } from '../core/types';

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** Re-reads a saved PoB2 build after it changes. Saves come in bursts (and can be half-written),
 *  so reads wait for a quiet `debounceMs`; a bad read reports an error and keeps the old snapshot. */
/** A file snapshot replaces the current one unless that is newer (ISO times compare as strings). The same save is
 *  read again, so a snapshot stored by an older app version gains what this one reads. */
export function shouldBind(currentTakenAt: string | undefined, fileTakenAt: string): boolean {
  return currentTakenAt === undefined || fileTakenAt >= currentTakenAt;
}

export class PobWatcher {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(
    readonly path: string,
    private readonly read: (p: string) => Promise<{ text: string; mtime: string }>,
    private readonly onSnap: (s: CharacterSnapshot) => void,
    private readonly onError: (msg: string) => void,
    private readonly debounceMs = 750,
  ) {}

  trigger(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.debounceMs);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.closed) return;
    let file: { text: string; mtime: string };
    try {
      file = await this.read(this.path);
    } catch {
      this.onError(`Couldn't read ${baseName(this.path)}: the file can't be opened`);
      return;
    }
    try {
      // The save time, not the read time: an old file read at start-up isn't "synced just now".
      const snap = parseCharacterInput(file.text, file.mtime);
      if (!this.closed) this.onSnap(snap);
    } catch (e) {
      this.onError(`Couldn't read ${baseName(this.path)}: ${e instanceof PobCodeError ? e.message : 'not a valid PoB code'}`);
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }
}
