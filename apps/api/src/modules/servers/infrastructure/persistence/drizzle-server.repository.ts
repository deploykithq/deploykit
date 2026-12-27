import { eq } from "drizzle-orm";

import { applications, composeServices, databases, servers } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Server } from "../../domain/server.entity";

import type { SQL } from "drizzle-orm";
import type { DB } from "../../../../db/index";
import type { ServerT } from "../../../../db/schema/index";
import type { ServerRepository } from "../../domain/server.repository";

export class DrizzleServerRepository implements ServerRepository {
  /** Each server's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Server, ServerT>();

  constructor(private readonly db: DB) {}

  findById(id: string): Promise<Server | null> {
    return this.findOne(eq(servers.id, id));
  }

  findLocal(): Promise<Server | null> {
    return this.findOne(eq(servers.isLocal, true));
  }

  async save(server: Server): Promise<void> {
    const row = this.toOrm(server);
    const before = this.stored.get(server);
    if (before) {
      const updated = await this.db
        .update(servers)
        .set(changedFields(before, row))
        .where(eq(servers.id, server.id))
        .returning({ id: servers.id });
      if (updated.length === 0) throw new Error(`Server ${server.id} does not exist`);
    } else {
      await this.db.insert(servers).values(row);
    }
    this.stored.set(server, row);
  }

  async countDeployed(id: string): Promise<number> {
    const counts = await Promise.all(
      [applications, databases, composeServices].map((table) =>
        this.db.$count(table, eq(table.serverId, id)),
      ),
    );
    return counts.reduce((total, count) => total + count, 0);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(servers).where(eq(servers.id, id));
  }

  private async findOne(where: SQL): Promise<Server | null> {
    const row = await this.db.query.servers.findFirst({ where });
    if (!row) return null;
    const server = new Server(row);
    this.stored.set(server, this.toOrm(server));
    return server;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(server: Server): ServerT {
    return server.toState();
  }
}
