import type { Stack } from "./stack.entity";

export interface StackRepository {
  findById(id: string): Promise<Stack | null>;
  /**
   * Inserts a new stack, or writes what changed since it was loaded. Throws if
   * a loaded stack was deleted in the meantime.
   */
  save(stack: Stack): Promise<void>;
  /** Its domains and deployments go with it. */
  delete(id: string): Promise<void>;
}
