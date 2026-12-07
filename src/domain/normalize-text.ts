// Goal text and template keywords are compared in this form, so case and punctuation never
// decide a match: "Node.js" and "node js" read the same (docs/domain.md section 6). Anything
// outside a-z and 0-9 counts as a separator.
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, ' ')
    .trim();
}
