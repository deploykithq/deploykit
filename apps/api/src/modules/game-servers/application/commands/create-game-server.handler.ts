import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";
import { splitSecrets } from "@/modules/game-servers/domain/game";
import { GameServer } from "@/modules/game-servers/domain/game-server.entity";

import type { SecretBox } from "@/shared/domain/secret-box";
import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";
import type { GameServerAccess } from "@/modules/game-servers/domain/game-server-access";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameSettings } from "@/modules/game-servers/domain/game-settings";
import type { HostPorts } from "@/modules/game-servers/domain/host-ports";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { CreateGameServerCommand } from "./create-game-server.command";

export interface CreatedGameServer {
  id: string;
  name: string;
  status: string;
  /** Shown this once. */
  generatedSecrets: Record<string, string>;
}

/**
 * Creates a server and, unless told not to, starts it. Left idle, it can be
 * given mods before its first start generates the world.
 */
export class CreateGameServerHandler {
  constructor(
    private readonly access: GameServerAccess,
    private readonly servers: GameServerRepository,
    private readonly catalog: GameCatalog,
    private readonly settings: GameSettings,
    private readonly mods: ModCatalog,
    private readonly ports: HostPorts,
    private readonly secretBox: SecretBox,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, input }: CreateGameServerCommand): Promise<CreatedGameServer> {
    const role = await this.access.roleIn(actor.user, input.projectId);
    if (!role) throw new DomainError("NOT_FOUND", "Project not found");
    assertCanOperate(role);
    // A modpack is code the server will run: the same bar as a mod.
    if (input.modpack && actor.user.role === "viewer") {
      throw new DomainError("FORBIDDEN", "Starting from a modpack needs the operator role");
    }
    await this.runtime.assertSupported(input.serverId ?? null);

    const game = await this.catalog.find(input.gameId);
    if (!game) throw new DomainError("NOT_FOUND", "Game not found in the catalogue");
    const { values, generated } = this.settings.forNew(game, input.values);
    const { config, secrets } = splitSecrets(game, { ...values, ...generated });
    const modpack = input.modpack ? await this.mods.findModpack(game, input.modpack) : null;

    if (await this.servers.isNameTaken(input.name)) {
      throw new DomainError("CONFLICT", `A game server named "${input.name}" already exists`);
    }
    await this.runtime.assertNameIsFree(input.name);

    const server = GameServer.create({
      projectId: input.projectId,
      serverId: input.serverId ?? null,
      name: input.name,
      game,
      config,
      secretConfig:
        Object.keys(secrets).length > 0 ? this.secretBox.sealEnvironment(secrets) : null,
      memoryMb: input.memoryMb,
      cpuMillicores: input.cpuMillicores ?? null,
      modpack,
      ports: await this.ports.allocate(game, input.ports ?? {}),
      start: input.start,
    });
    server.useImage(this.settings.imageOf(server));
    await this.servers.save(server);
    if (input.start) this.runtime.provision(server);

    await this.audit.record(actor, server, "game_server.create", {
      gameId: game.id,
      projectId: server.projectId,
      start: input.start,
    });
    return {
      id: server.id,
      name: server.name,
      status: server.status,
      generatedSecrets: splitSecrets(game, generated).secrets,
    };
  }
}
