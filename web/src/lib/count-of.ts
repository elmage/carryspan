// "1 hour", "2 hours": the plural is the noun with an s, which is all the nouns here need.
export function countOf(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}
