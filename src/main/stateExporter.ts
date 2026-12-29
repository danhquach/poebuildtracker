/** Writes the exported state soon after a change: calls within `delayMs` share one write, and an unchanged state isn't written again. */
export class StateExporter {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last: string | undefined;

  constructor(
    private readonly build: () => object,
    private readonly write: (state: object) => void,
    private readonly delayMs = 500,
    private readonly retryMs = 2000,
  ) {}

  schedule(ms = this.delayMs): void {
    // The first call sets the time: a busy game log can't keep pushing the write back.
    this.timer ??= setTimeout(() => this.flush(), ms);
  }

  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const state = this.build();
    const json = JSON.stringify(state);
    if (json === this.last) return;
    try {
      this.write({ ...state, exportedAt: new Date().toISOString() });
      this.last = json;
    } catch {
      // Windows refuses the rename while a reader has the file open.
      this.schedule(this.retryMs);
    }
  }
}
