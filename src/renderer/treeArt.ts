/** How many pictures are asked for at once: each new one is read from the game files. */
const AT_ONCE = 6;

/**
 * The game's pictures for the tree map, fetched as they come into view. A draw calls `get` for each one it wants, then `load`;
 * what an earlier draw wanted and this one doesn't is dropped, so a quick pan doesn't leave a queue behind.
 */
export class Pictures<T> {
  /** undefined: on its way. null: can't be read, so the node stays plain. */
  private readonly known = new Map<number, T | null | undefined>();
  private readonly wanted = new Set<number>();
  private loading = 0;

  constructor(private readonly fetch: (picture: number) => Promise<T>, private readonly changed: () => void) {}

  get(picture: number): T | undefined {
    if (!this.known.has(picture)) this.wanted.add(picture);
    return this.known.get(picture) ?? undefined;
  }

  load() {
    for (const picture of this.wanted) {
      if (this.loading >= AT_ONCE) break;
      this.known.set(picture, undefined);
      this.loading++;
      void this.fetch(picture).catch(() => null).then((image) => {
        this.known.set(picture, image);
        this.loading--;
        this.changed();
      });
    }
    this.wanted.clear();
  }
}

export async function fetchPicture(picture: number): Promise<ImageBitmap> {
  const image = new Image();
  image.src = `poe-icon://tree/${picture}`;
  await image.decode();
  return createImageBitmap(image);
}
