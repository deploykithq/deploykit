import { splitSecrets } from "@/modules/game-servers/domain/game";

import type { SecretBox } from "@/shared/domain/secret-box";
import type {
  GameServer,
  GameServerSettings,
} from "@/modules/game-servers/domain/game-server.entity";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameSettings } from "@/modules/game-servers/domain/game-settings";
import type { HostPorts } from "@/modules/game-servers/domain/host-ports";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { GameServerChanges, UpdateGameServerCommand } from "./update-game-server.command";

/** Settings are part of the container, so changing them rebuilds it. */
export class UpdateGameServerHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly settings: GameSettings,
    private readonly ports: HostPorts,
    private readonly secretBox: SecretBox,
    private readonly runtime: GameServerRuntime,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({
    actor,
    serverId,
    changes,
  }: UpdateGameServerCommand): Promise<{ restarted: boolean }> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertWorldInPlace();
    const before = server.copy();

    server.configure({
      ...(changes.values ? this.newValues(server, changes.values) : {}),
      memoryMb: changes.memoryMb,
      cpuMillicores: changes.cpuMillicores,
    });
    if (changes.ports) {
      const current = Object.fromEntries(server.ports.map((p) => [p.name, p.hostPort]));
      const chosen = { ...current, ...changes.ports };
      server.configure({ ports: await this.ports.allocate(server.game, chosen, server.id) });
    }
    server.useImage(this.settings.imageOf(server));
    await this.servers.save(server);
    const result = await this.runtime.rebuild(before, server);

    await this.audit.record(actor, server, "game_server.update", {
      keys: Object.keys(changes.values ?? {}),
      ports: changes.ports,
      memoryMb: changes.memoryMb,
    });
    return result;
  }

  private newValues(
    server: GameServer,
    input: NonNullable<GameServerChanges["values"]>,
  ): GameServerSettings {
    const secrets = server.secretConfig ? this.secretBox.openEnvironment(server.secretConfig) : {};
    const changed = splitSecrets(
      server.game,
      this.settings.forChange(server.game, input, { ...server.config, ...secrets }),
    );
    return {
      config: { ...server.config, ...changed.config },
      ...(Object.keys(changed.secrets).length > 0
        ? { secretConfig: this.secretBox.sealEnvironment({ ...secrets, ...changed.secrets }) }
        : {}),
    };
  }
}
