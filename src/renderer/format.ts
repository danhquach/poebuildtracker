/** Guide titles are link slugs: "deadrabbit-crossbow-lich" → "Deadrabbit Crossbow Lich". */
export function guideTitle(slug: string): string {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
