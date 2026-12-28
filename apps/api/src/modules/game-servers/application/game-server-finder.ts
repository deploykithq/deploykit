import { DomainError } from "@/shared/domain/errors";
import {
  assertCanOperate,
  assertIsAdmin,
  canOperate,
  canView,
  canViewSecrets,
} from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectRole } from "@/shared/domain/project-role";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerAccess } from "@/modules/game-servers/domain/game-server-access";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";

export type Level = "view" | "operate" | "admin" | "secrets";

/** Config files hold passwords, so reading files takes the same as secrets. */
const assertCanViewSecrets = (role: ProjectRole): void => {
  if (!canViewSecrets(role)) {
    throw new DomainError("FORBIDDEN", "You cannot view this server's files or secrets");
  }
};

const ASSERT: Record<Level, (role: ProjectRole) => void> = {
  view: () => {},
  operate: assertCanOperate,
  admin: assertIsAdmin,
  secrets: assertCanViewSecrets,
};

/**
 * Changing what code a server runs, or what it is told, is as powerful as a
 * terminal: it takes the global role as well. The router enforces that; this
 * tells clients whether to offer it.
 */
export const mayChangeCode = (actor: Actor, role: ProjectRole): boolean =>
  canOperate(role) && actor.user.role !== "viewer";

/** Finds servers for those who may act on them. */
export class GameServerFinder {
  constructor(
    private readonly access: GameServerAccess,
    private readonly servers: GameServerRepository,
  ) {}

  /** Whoever has no role in its project cannot tell whether the server exists. */
  async find(
    actor: Actor,
    serverId: string,
    level: Level,
  ): Promise<{ server: GameServer; role: ProjectRole }> {
    const role = await this.access.roleOn(actor.user, serverId);
    const server = role && canView(role) ? await this.servers.findById(serverId) : null;
    if (!role || !server) throw new DomainError("NOT_FOUND", "Game server not found");
    ASSERT[level](role);
    return { server, role };
  }

  async findOperable(actor: Actor, serverId: string): Promise<GameServer> {
    return (await this.find(actor, serverId, "operate")).server;
  }

  /** For what changes its mods. */
  async findModdable(actor: Actor, serverId: string): Promise<GameServer> {
    const server = await this.findOperable(actor, serverId);
    server.assertSupportsMods();
    return server;
  }
}
