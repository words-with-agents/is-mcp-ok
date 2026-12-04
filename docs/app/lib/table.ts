import { reactive } from "vue";

/** The shared parts of the page's tables: which column one sorts by, and in which direction. */

export interface Sort<K extends string = string> {
  key: K;
  dir: "desc" | "asc";
}

/** A table's sort, heaviest first; picking the column it sorts by again flips the direction. */
export function useSort<K extends string>(key: K) {
  const sort = reactive({ key, dir: "desc" }) as Sort<K>; // reactive() widens the key to string
  const by = (next: K) => {
    if (sort.key === next) sort.dir = sort.dir === "desc" ? "asc" : "desc";
    else Object.assign(sort, { key: next, dir: "desc" });
  };
  return { sort, by };
}

/** Compares two rows by a number in the sort's direction; ties keep their order. */
export const compareBy =
  <T>(value: (row: T) => number, dir: Sort["dir"]) =>
  (a: T, b: T) =>
    dir === "desc" ? value(b) - value(a) : value(a) - value(b);
