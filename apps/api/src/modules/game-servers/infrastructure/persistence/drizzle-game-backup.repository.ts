import { and, desc, eq } from "drizzle-orm";

import { gameServerBackups } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { GameBackup } from "@/modules/game-servers/domain/game-backup";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";

export class DrizzleGameBackupRepository implements GameBackupRepository {
  constructor(private readonly db: DB) {}

  listOf(serverId: string): Promise<GameBackup[]> {
    return this.db.query.gameServerBackups.findMany({
      where: eq(gameServerBackups.gameServerId, serverId),
      orderBy: [desc(gameServerBackups.startedAt)],
    });
  }

  async find(serverId: string, backupId: string): Promise<GameBackup | null> {
    const row = await this.db.query.gameServerBackups.findFirst({
      where: and(eq(gameServerBackups.id, backupId), eq(gameServerBackups.gameServerId, serverId)),
    });
    return row ?? null;
  }

  async save(backup: GameBackup): Promise<void> {
    await this.db
      .insert(gameServerBackups)
      .values(backup)
      .onConflictDoUpdate({ target: gameServerBackups.id, set: backup });
  }

  async delete(backupId: string): Promise<void> {
    await this.db.delete(gameServerBackups).where(eq(gameServerBackups.id, backupId));
  }
}
