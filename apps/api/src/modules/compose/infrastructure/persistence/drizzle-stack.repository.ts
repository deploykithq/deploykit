import { eq } from "drizzle-orm";

import { composeServices } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Stack } from "../../domain/stack.entity";

import type { DB } from "../../../../db/index";
import type { ComposeServiceT } from "../../../../db/schema/index";
import type { StackRepository } from "../../domain/stack.repository";

export class DrizzleStackRepository implements StackRepository {
  /** Each stack's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Stack, ComposeServiceT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Stack | null> {
    const row = await this.db.query.composeServices.findFirst({
      where: eq(composeServices.id, id),
    });
    return row ? this.toDomain(row) : null;
  }

  async save(stack: Stack): Promise<void> {
    const row = this.toOrm(stack);
    const before = this.stored.get(stack);
    if (before) {
      const updated = await this.db
        .update(composeServices)
        .set(changedFields(before, row))
        .where(eq(composeServices.id, stack.id))
        .returning({ id: composeServices.id });
      if (updated.length === 0) throw new Error(`Stack ${stack.id} does not exist`);
    } else {
      await this.db.insert(composeServices).values(row);
    }
    this.stored.set(stack, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(composeServices).where(eq(composeServices.id, id));
  }

  private toDomain(row: ComposeServiceT): Stack {
    const stack = new Stack(row);
    this.stored.set(stack, this.toOrm(stack));
    return stack;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(stack: Stack): ComposeServiceT {
    return stack.toState();
  }
}
