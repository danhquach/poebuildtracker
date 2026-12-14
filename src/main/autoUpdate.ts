/** What the update banner shows. Automatic checks only ever show an update; a manual check also reports
 *  "checking", "up to date" and "couldn't check". */
export type UpdateState =
  | { state: 'checking' }
  | { state: 'latest' }
  | { state: 'failed' }
  | { state: 'available'; version: string; url: string }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string };

/** The part of electron-updater's autoUpdater this uses. */
export interface Updater {
  on(event: string, fn: (arg: any) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
}

export interface UpdateDeps {
  /** electron-updater in the installed app; undefined in a dev build. */
  updater?: Updater;
  /** Dev builds: the GitHub releases check, for a banner that opens the release page. */
  fallback: () => Promise<{ version: string; url: string } | undefined>;
  enabled: () => boolean;
  onChange: (s: UpdateState | undefined) => void;
  openPage: (url: string) => void;
}

export class UpdateController {
  state: UpdateState | undefined;
  private manual = false;

  constructor(private deps: UpdateDeps) {
    const u = deps.updater;
    if (!u) return;
    u.on('update-available', (info) => this.set({ state: 'downloading', version: String(info?.version ?? ''), percent: 0 }));
    u.on('download-progress', (p) => {
      if (this.state?.state === 'downloading') this.set({ ...this.state, percent: Math.round(Number(p?.percent) || 0) });
    });
    u.on('update-downloaded', (info) => this.set({ state: 'ready', version: String(info?.version ?? '') }));
    u.on('update-not-available', () => this.settle({ state: 'latest' }));
    u.on('error', () => this.settle({ state: 'failed' }));
  }

  private set(s: UpdateState | undefined) {
    this.state = s;
    this.deps.onChange(s);
  }

  /** End of a check with nothing to install: a manual check says so, an automatic one stays silent. */
  private settle(s: UpdateState) {
    if (this.busy()) return;
    this.set(this.manual ? s : undefined);
  }

  private busy() {
    return this.state?.state === 'downloading' || this.state?.state === 'ready';
  }

  /** Automatic checks respect the setting; Check now always runs. */
  async check(manual: boolean): Promise<void> {
    if (this.busy() || (!manual && !this.deps.enabled())) return;
    this.manual = manual;
    if (manual) this.set({ state: 'checking' });
    const u = this.deps.updater;
    if (u) {
      try {
        await u.checkForUpdates();
      } catch {
        this.settle({ state: 'failed' });
      }
      return;
    }
    const r = await this.deps.fallback();
    if (r) this.set({ state: 'available', ...r });
    else this.settle({ state: 'latest' });
  }

  /** The banner's button: install a downloaded update, or open the release page (dev builds). */
  act(): void {
    if (this.state?.state === 'ready') this.deps.updater?.quitAndInstall();
    else if (this.state?.state === 'available') this.deps.openPage(this.state.url);
  }

  /** Automatic checks turned off: drop a banner, but keep a download in progress or ready to install. */
  disable(): void {
    if (!this.busy()) this.set(undefined);
  }
}
