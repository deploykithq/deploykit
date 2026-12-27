import { eq } from "drizzle-orm";

import { servers, sshKeys } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { SshKey } from "../../domain/ssh-key.entity";

import type { DB } from "../../../../db/index";
import type { SshKeyT } from "../../../../db/schema/index";
import type { SshKeyRepository } from "../../domain/ssh-key.repository";

export class DrizzleSshKeyRepository implements SshKeyRepository {
  /** Each key's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<SshKey, SshKeyT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<SshKey | null> {
    const row = await this.db.query.sshKeys.findFirst({ where: eq(sshKeys.id, id) });
    if (!row) return null;
    const key = new SshKey(row);
    this.stored.set(key, this.toOrm(key));
    return key;
  }

  async serversUsing(id: string): Promise<string[]> {
    const users = await this.db.query.servers.findMany({
      where: eq(servers.sshKeyId, id),
      columns: { name: true },
    });
    return users.map((server) => server.name);
  }

  async save(key: SshKey): Promise<void> {
    const row = this.toOrm(key);
    const before = this.stored.get(key);
    if (before) {
      const updated = await this.db
        .update(sshKeys)
        .set(changedFields(before, row))
        .where(eq(sshKeys.id, key.id))
        .returning({ id: sshKeys.id });
      if (updated.length === 0) throw new Error(`SSH key ${key.id} does not exist`);
    } else {
      await this.db.insert(sshKeys).values(row);
    }
    this.stored.set(key, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(sshKeys).where(eq(sshKeys.id, id));
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(key: SshKey): SshKeyT {
    return key.toState();
  }
}
