/**
 * The fields of `after` that differ from `before`, plus `updatedAt` if it has
 * one.
 *
 * Writing whole rows back would let two people editing different fields at the
 * same time undo each other's change.
 */
export const changedFields = <T extends object>(before: T, after: T): Partial<T> => {
  const changes: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (key === "updatedAt" || after[key] !== before[key]) changes[key] = after[key];
  }
  return changes;
};
