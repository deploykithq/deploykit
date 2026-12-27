import { desc, eq } from "drizzle-orm";

import { users } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { User } from "../../domain/user.entity";

import type { SQL } from "drizzle-orm";
import type { DB } from "../../../../db/index";
import type { UserT } from "../../../../db/schema/index";
import type { UserRepository } from "../../domain/user.repository";

export class DrizzleUserRepository implements UserRepository {
  /** Each user's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<User, UserT>();

  constructor(private readonly db: DB) {}

  async isEmpty(): Promise<boolean> {
    return (await this.db.select({ id: users.id }).from(users).limit(1)).length === 0;
  }

  findById(id: string): Promise<User | null> {
    return this.findOne(eq(users.id, id));
  }

  findByEmail(email: string): Promise<User | null> {
    return this.findOne(eq(users.email, email));
  }

  async list(): Promise<User[]> {
    const rows = await this.db.query.users.findMany({ orderBy: [desc(users.createdAt)] });
    return rows.map((row) => this.toDomain(row));
  }

  async save(user: User): Promise<void> {
    const row = this.toOrm(user);
    const before = this.stored.get(user);
    if (before) {
      const updated = await this.db
        .update(users)
        .set(changedFields(before, row))
        .where(eq(users.id, user.id))
        .returning({ id: users.id });
      if (updated.length === 0) throw new Error(`User ${user.id} does not exist`);
    } else {
      await this.db.insert(users).values(row);
    }
    this.stored.set(user, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(users).where(eq(users.id, id));
  }

  private async findOne(where: SQL): Promise<User | null> {
    const row = await this.db.query.users.findFirst({ where });
    return row ? this.toDomain(row) : null;
  }

  private toDomain(row: UserT): User {
    const user = new User(row);
    this.stored.set(user, this.toOrm(user));
    return user;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(user: User): UserT {
    return user.toState();
  }
}
