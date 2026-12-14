import { PobCodeError, parseCharacterInput } from '../core/pobCode';
import type { CharacterSnapshot } from '../core/types';

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** Re-reads a saved PoB2 build after it changes. Saves come in bursts (and can be half-written),
 *  so reads wait for a quiet `debounceMs`; a bad read reports an error and keeps the old snapshot. */
export class PobWatcher {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;

  constructor(
    readonly path: string,
    private readonly read: (p: string) => Promise<string>,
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
    let text: string;
    try {
      text = await this.read(this.path);
    } catch {
      this.onError(`Couldn't read ${baseName(this.path)}: the file can't be opened`);
      return;
    }
    try {
      this.onSnap(parseCharacterInput(text, new Date().toISOString()));
    } catch (e) {
      this.onError(`Couldn't read ${baseName(this.path)}: ${e instanceof PobCodeError ? e.message : 'not a valid PoB code'}`);
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
  }
}
