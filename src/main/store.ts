import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** JSON files in the app's data folder. `Set`s are stored as `{ "$set": [...] }` and come back as Sets. */
export class Store {
  constructor(private readonly dir: string) {}

  load<T>(name: string, fallback: T): T {
    try {
      return JSON.parse(readFileSync(this.file(name), 'utf8'), (_k, v) =>
        v && typeof v === 'object' && Array.isArray(v.$set) ? new Set(v.$set) : v,
      ) as T;
    } catch {
      return fallback;
    }
  }

  save(name: string, value: unknown, indent?: number): void {
    mkdirSync(this.dir, { recursive: true });
    const json = JSON.stringify(value, (_k, v) => (v instanceof Set ? { $set: [...v] } : v), indent);
    // Write then rename, so a crash mid-write never leaves a half file.
    const tmp = this.file(name) + '.tmp';
    writeFileSync(tmp, json);
    renameSync(tmp, this.file(name));
  }

  private file(name: string) {
    return join(this.dir, `${name}.json`);
  }
}
