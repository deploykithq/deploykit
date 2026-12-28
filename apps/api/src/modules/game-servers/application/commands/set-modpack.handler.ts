import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { Modpack } from "@/modules/game-servers/domain/mod";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { SetModpackCommand } from "./set-modpack.command";

export class SetModpackHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly catalog: ModCatalog,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, modpack: ref }: SetModpackCommand): Promise<Modpack | null> {
    const server = await this.finder.findModdable(actor, serverId);
    const modpack = ref ? await this.catalog.findModpack(server.game, ref) : null;
    server.chooseModpack(modpack);
    await this.servers.save(server);
    await this.audit.record(actor, server, "game_server.modpack_set", {
      modpack: modpack ? `${modpack.name} ${modpack.versionLabel}` : null,
    });
    return modpack;
  }
}
