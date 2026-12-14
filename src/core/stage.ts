import type { Guide, Stage } from './types';

const actOf = (name: string) => {
  const m = /^act\s*(\d+)\b/i.exec(name.trim());
  return m ? Number(m[1]) : undefined;
};

/** A manual pick wins until the act changes; then the act's stage; else the first stage. */
export function pickStage(guide: Guide, act: number | undefined, manual?: { stage: string; act: number | undefined }): Stage {
  if (manual && manual.act === act) {
    const s = guide.stages.find((x) => x.name === manual.stage);
    if (s) return s;
  }
  return (act !== undefined && guide.stages.find((s) => actOf(s.name) === act)) || guide.stages[0]!;
}
