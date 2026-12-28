import { DomainError } from "@/shared/domain/errors";
import { canViewSecrets } from "@/shared/domain/project-role";
import { mayChangeCode } from "@/modules/game-servers/application/game-server-finder";

import type { GameFiles } from "@/modules/game-servers/domain/game-files";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";
import type { Mod, ModFilter, Modpack } from "@/modules/game-servers/domain/mod";
import type { ModCatalog } from "@/modules/game-servers/domain/mod-catalog";
import type { ModRepository } from "@/modules/game-servers/domain/mod.repository";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { ListModsQuery } from "./list-mods.query";

export interface ServerMods {
  mods: Mod[];
  modpack: Modpack | null;
  /** The next version of the game may break its mods, which stay pinned. */
  followsLatest: boolean;
  /** Installed by the image, or uploaded by hand. */
  onDisk: { directory: string; files: string[] }[];
  pending: boolean;
  destructive: boolean;
  /** If not, its first start applies what is pending. */
  built: boolean;
  filter: ModFilter | null;
  /** Why its settings take no mods. */
  unsupported: string | null;
  canEdit: boolean;
}

export class ListModsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly mods: ModRepository,
    private readonly catalog: ModCatalog,
    private readonly files: GameFiles,
  ) {}

  async execute({ actor, serverId }: ListModsQuery): Promise<ServerMods> {
    const { server, role } = await this.finder.find(actor, serverId, "view");
    server.assertSupportsMods();
    const [mods, onDisk, changes, compatibility] = await Promise.all([
      this.mods.listOf(server.id),
      canViewSecrets(role) ? this.onDisk(server) : [],
      this.catalog.pendingChanges(server),
      this.compatibility(server),
    ]);
    return {
      mods,
      modpack: server.modpack,
      followsLatest: mods.length > 0 && this.catalog.followsLatest(server),
      onDisk,
      ...changes,
      built: server.isBuilt,
      ...compatibility,
      canEdit: mayChangeCode(actor, role),
    };
  }

  private async compatibility(server: GameServer) {
    try {
      return { filter: await this.catalog.filterFor(server), unsupported: null };
    } catch (err) {
      if (err instanceof DomainError) return { filter: null, unsupported: err.message };
      throw err;
    }
  }

  /** One folder after another: they share a helper container. */
  private async onDisk(server: GameServer): Promise<ServerMods["onDisk"]> {
    const found: ServerMods["onDisk"] = [];
    for (const { volume, path } of server.game.mods?.directories ?? []) {
      const listing = await this.files.list(server, volume, path).catch(() => null);
      const files = (listing?.entries ?? []).filter((entry) => entry.type === "file");
      found.push({ directory: path, files: files.map((entry) => entry.name) });
    }
    return found;
  }
}
