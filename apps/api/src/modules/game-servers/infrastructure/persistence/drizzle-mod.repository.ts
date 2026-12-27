import { and, asc, eq } from "drizzle-orm";

import { gameServerMods } from "@/db/schema/index";
import { DomainError } from "@/shared/domain/errors";
import { isUniqueViolation } from "./unique-violation";

import type { DB } from "@/db/index";
import type { Mod } from "@/modules/game-servers/domain/mod";
import type { ModChanges, ModRepository } from "@/modules/game-servers/domain/mod.repository";

export class DrizzleModRepository implements ModRepository {
  constructor(private readonly db: DB) {}

  listOf(serverId: string): Promise<Mod[]> {
    return this.db.query.gameServerMods.findMany({
      where: eq(gameServerMods.gameServerId, serverId),
      orderBy: [asc(gameServerMods.name)],
    });
  }

  async find(serverId: string, modId: string): Promise<Mod | null> {
    const row = await this.db.query.gameServerMods.findFirst({
      where: and(eq(gameServerMods.id, modId), eq(gameServerMods.gameServerId, serverId)),
    });
    return row ?? null;
  }

  async add(
    mod: Mod,
    { missing, disabled }: { missing: Mod[]; disabled: Mod[] },
  ): Promise<{ added: Mod[]; enabled: Mod[] }> {
    try {
      return await this.db.transaction(async (tx) => {
        await tx.insert(gameServerMods).values(mod);
        const added: Mod[] = [];
        for (const required of missing) {
          added.push(
            ...(await tx.insert(gameServerMods).values(required).onConflictDoNothing().returning()),
          );
        }
        const enabled: Mod[] = [];
        for (const { id } of disabled) {
          enabled.push(
            ...(await tx
              .update(gameServerMods)
              .set({ enabled: true, updatedAt: new Date() })
              .where(eq(gameServerMods.id, id))
              .returning()),
          );
        }
        return { added, enabled };
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      throw new DomainError("CONFLICT", `${mod.name} is already on this server`);
    }
  }

  async update(modId: string, changes: ModChanges): Promise<Mod> {
    const [updated] = await this.db
      .update(gameServerMods)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(gameServerMods.id, modId))
      .returning();
    if (!updated) throw new DomainError("NOT_FOUND", "Mod not found");
    return updated;
  }

  async delete(modId: string): Promise<void> {
    await this.db.delete(gameServerMods).where(eq(gameServerMods.id, modId));
  }
}
