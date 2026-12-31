import { basename } from 'node:path';
import type { IconCache } from './iconCache';
import type { PassiveTree } from '../core/passives';
import type { TreeArt, TreeMap } from '../core/treeMap';
import { gemIconPath, itemIconPath, type IconIndex } from './iconPaths';

/** The window loads icons as `poe-icon://icons/<file>.png` and the tree's pictures as `poe-icon://tree/<number>`; only files this app made are served. */
export const ICON_SCHEME = 'poe-icon';
export const ICONS_LOADING = 'Reading item icons from the game files…';
export const ICONS_OFF = "Item icons are off: couldn't read the game files. Names show as text.";

/** Icon URLs for the window. Everything is optional: any failure leaves names as text, with one notice. */
export class Icons {
  private state: 'loading' | 'ready' | 'failed' = 'loading';
  private cache: IconCache | undefined;
  private index: IconIndex | undefined;
  /** The game's passives; undefined until they are read, or when they can't be. */
  passives: PassiveTree | undefined;
  /** Where they sit on the tree. */
  treeMap: TreeMap | undefined;
  /** 'failed': there will be no map. */
  mapState: 'loading' | 'ready' | 'failed' = 'loading';
  /** .dds path → URL; null while it is being made, or when it can't be. */
  private urls = new Map<string, string | null>();
  /** PNG file name → full path, for the protocol handler. */
  private files = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  readonly ready: Promise<void>;

  constructor(open: () => Promise<IconCache>, private changed: () => void) {
    this.ready = (async () => {
      try {
        const cache = (this.cache = await open());
        // On its own: a patch can break one table and leave the other readable.
        this.passives = await cache.passives().catch(() => undefined);
        this.treeMap = await cache.treeMap().catch(() => undefined);
        this.mapState = this.treeMap ? 'ready' : 'failed';
        this.index = await cache.index();
        this.state = 'ready';
      } catch {
        this.state = 'failed';
        if (!this.treeMap) this.mapState = 'failed';
      }
      this.changed();
    })();
  }

  get notice(): string | undefined {
    return this.state === 'loading' ? ICONS_LOADING : this.state === 'failed' ? ICONS_OFF : undefined;
  }

  gem(id: string): string | undefined {
    return this.url(this.index && gemIconPath(this.index, id));
  }

  item(base: string | undefined, unique?: string): string | undefined {
    return this.url(this.index && itemIconPath(this.index, base, unique));
  }

  /** The pictures the tree is drawn with; undefined when the game's lists of them can't be read. */
  async treeArt(): Promise<TreeArt | undefined> {
    await this.ready;
    const art = await this.cache?.treeArt().catch(() => undefined);
    return art && { frames: art.frames, nodes: art.nodes, emblems: art.emblems };
  }

  /** The PNG of one of those pictures, made on the first ask. */
  async treePicture(picture: string): Promise<string | undefined> {
    return /^\d{1,5}$/.test(picture) ? this.cache?.treePng(Number(picture)).catch(() => undefined) : undefined;
  }

  /** The PNG behind a URL's file name; undefined for anything this didn't make. */
  file(name: string): string | undefined {
    return this.files.get(name);
  }

  /** The URL once the PNG exists. The first ask starts making it, and the window is told when it is ready. */
  private url(dds: string | undefined): string | undefined {
    if (!dds || !this.cache) return undefined;
    const known = this.urls.get(dds);
    if (known !== undefined) return known ?? undefined;
    this.urls.set(dds, null);
    void this.cache.png(dds).then((png) => {
      if (!png) return;
      const name = basename(png);
      this.files.set(name, png);
      this.urls.set(dds, `${ICON_SCHEME}://icons/${encodeURIComponent(name)}`);
      // Many icons finish together: one redraw for the lot.
      this.timer ??= setTimeout(() => { this.timer = undefined; this.changed(); }, 50);
    }, () => undefined);
    return undefined;
  }
}
