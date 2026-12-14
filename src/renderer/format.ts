/** Guide titles are link slugs: "deadrabbit-crossbow-lich" → "Deadrabbit Crossbow Lich". */
export function guideTitle(slug: string): string {
  // A real name (from the .build files) is shown as it is.
  if (/\s/.test(slug)) return slug;
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
