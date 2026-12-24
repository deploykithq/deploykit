/**
 * The fields of `after` that differ from `before`, plus `updatedAt` so that a
 * save always writes something.
 *
 * Writing whole rows back would let two people editing different fields at the
 * same time undo each other's change.
 */
export const changedFields = <T extends { updatedAt?: Date }>(before: T, after: T): Partial<T> => {
  const changes: Partial<T> = { updatedAt: after.updatedAt } as Partial<T>;
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (after[key] !== before[key]) changes[key] = after[key];
  }
  return changes;
};
