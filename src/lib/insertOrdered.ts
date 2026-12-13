// Insert `items` (each with a 0-based `order`) into `list` at their requested index.
// Lowest order first; ties keep input order (stable) instead of reversing.
export function insertOrdered<T, I extends { order: number }>(list: T[], items: I[], toItem: (i: I) => T): T[] {
  const out = [...list];
  const sorted = items.map((it, n) => ({ it, n })).sort((a, b) => a.it.order - b.it.order || a.n - b.n);
  let prev = -1;
  let ties = 0;
  for (const { it } of sorted) {
    ties = it.order === prev ? ties + 1 : 0;
    prev = it.order;
    out.splice(Math.min(it.order + ties, out.length), 0, toItem(it));
  }
  return out;
}
