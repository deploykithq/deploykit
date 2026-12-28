import { eq, inArray } from "drizzle-orm";

import { gameServerPorts, gameServers } from "@/db/schema/index";
import { DomainError } from "@/shared/domain/errors";
import { changedFields } from "@/shared/infrastructure/changed-fields";
import { REPLACING_WORLD } from "@/modules/game-servers/domain/game-server.entity";
import { toDomain, toPortRows, toRow } from "./game-server.mapper";
import { isUniqueViolation } from "./unique-violation";

import type { DB } from "@/db/index";
import type { GameServerT } from "@/db/schema/index";
import type { GamePort, GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";

export class DrizzleGameServerRepository implements GameServerRepository {
  /** Each server as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<GameServer, { row: GameServerT; ports: GamePort[] }>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<GameServer | null> {
    const row = await this.db.query.gameServers.findFirst({
      where: eq(gameServers.id, id),
      with: { ports: true },
    });
    if (!row) return null;
    const server = toDomain(row);
    this.remember(server);
    return server;
  }

  async listReplacingWorld(): Promise<GameServer[]> {
    const rows = await this.db.query.gameServers.findMany({
      where: inArray(gameServers.status, REPLACING_WORLD),
      with: { ports: true },
    });
    return rows.map((row) => {
      const server = toDomain(row);
      this.remember(server);
      return server;
    });
  }

  async isNameTaken(name: string): Promise<boolean> {
    const row = await this.db.query.gameServers.findFirst({
      where: eq(gameServers.name, name),
      columns: { id: true },
    });
    return row !== undefined;
  }

  async save(server: GameServer): Promise<void> {
    const before = this.stored.get(server);
    try {
      await (before ? this.update(server, before) : this.insert(server));
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const what = before ? "One of those ports" : "That name or one of those ports";
      throw new DomainError("CONFLICT", `${what} was just taken. Try again.`);
    }
    this.remember(server);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(gameServers).where(eq(gameServers.id, id));
  }

  private async insert(server: GameServer): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(gameServers).values(toRow(server));
      await tx.insert(gameServerPorts).values(toPortRows(server.id, server.ports));
    });
  }

  private async update(
    server: GameServer,
    before: { row: GameServerT; ports: GamePort[] },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(gameServers)
        .set(changedFields(before.row, toRow(server)))
        .where(eq(gameServers.id, server.id))
        .returning({ id: gameServers.id });
      if (updated.length === 0) throw new Error(`Game server ${server.id} does not exist`);
      if (server.ports === before.ports) return;
      await tx.delete(gameServerPorts).where(eq(gameServerPorts.gameServerId, server.id));
      await tx.insert(gameServerPorts).values(toPortRows(server.id, server.ports));
    });
  }

  private remember(server: GameServer): void {
    this.stored.set(server, { row: toRow(server), ports: server.ports });
  }
}
