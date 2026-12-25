import { DomainError } from "../../../shared/domain/errors";

import type { GameServer } from "../domain/game-server.entity";
import type { Mod } from "../domain/mod";
import type { ModRepository } from "../domain/mod.repository";

export const findMod = async (
  mods: ModRepository,
  server: GameServer,
  modId: string,
): Promise<Mod> => {
  const mod = await mods.find(server.id, modId);
  if (!mod) throw new DomainError("NOT_FOUND", "Mod not found");
  return mod;
};
