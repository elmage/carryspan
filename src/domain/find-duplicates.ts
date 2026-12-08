// Groups come back in the order their key first appears, and the items of a group in input
// order, so the messages built from them read the same on every run. Keys compare as the keys
// of a Map do.
export function findDuplicates<Item, Key>(
  items: readonly Item[],
  keyOf: (item: Item) => Key,
): readonly (readonly [key: Key, group: readonly Item[]])[] {
  return [...Map.groupBy(items, keyOf)].filter(([, group]) => group.length > 1);
}
