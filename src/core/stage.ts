import type { Guide, Stage } from './types';

const actOf = (name: string) => {
  const m = /^act\s*(\d+)\b/i.exec(name.trim());
  return m ? Number(m[1]) : undefined;
};

/**
 * The guide loaded in game (its stage file name, from the log) pre-selects the guide. A manual pick wins until
 * another guide is loaded in game. Else the first guide.
 */
export function pickGuide(guides: Guide[], loadedFile: string | undefined, manual?: { key: string; loadedFile: string | undefined }): Guide | undefined {
  if (manual && manual.loadedFile === loadedFile) {
    const g = guides.find((x) => x.key === manual.key);
    if (g) return g;
  }
  const lower = loadedFile?.toLowerCase();
  return (lower && guides.find((g) => g.stages.some((s) => s.file.toLowerCase() === lower))) || guides[0];
}

/** A manual pick wins until the act changes; then the act's stage; else the first stage. */
export function pickStage(guide: Guide, act: number | undefined, manual?: { stage: string; act: number | undefined }): Stage {
  if (manual && manual.act === act) {
    const s = guide.stages.find((x) => x.name === manual.stage);
    if (s) return s;
  }
  return (act !== undefined && guide.stages.find((s) => actOf(s.name) === act)) || guide.stages[0]!;
}
