import type { GameServerJobs } from "../../domain/game-server-jobs";
import type { ModCatalog } from "../../domain/mod-catalog";
import type { BackupLauncher } from "../backup-launcher";
import type { GameServerAudit } from "../game-server-audit";
import type { GameServerFinder } from "../game-server-finder";
import type { ApplyModsCommand } from "./apply-mods.command";

export interface AppliedMods {
  queued: boolean;
  safetyBackup: boolean;
  appliesOnStart: boolean;
}

/** Rebuilds the server with its list of mods as it is now. */
export class ApplyModsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly catalog: ModCatalog,
    private readonly backups: BackupLauncher,
    private readonly jobs: GameServerJobs,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, safetyBackup }: ApplyModsCommand): Promise<AppliedMods> {
    const server = await this.finder.findModdable(actor, serverId);
    server.assertNotBusy();
    // Its first start builds it with the current list.
    if (!server.isBuilt) return { queued: false, safetyBackup: false, appliesOnStart: true };

    // Taking mods away can break a world.
    const { destructive: forced } = await this.catalog.pendingChanges(server);
    const withBackup = safetyBackup || forced;
    const safety = withBackup ? await this.backups.launch(actor, server, "pre-mods") : undefined;
    await this.jobs.applyMods(server.id, safety);
    await this.audit.record(actor, server, "game_server.mods_apply", {
      safetyBackup: withBackup,
      forced,
    });
    return { queued: true, safetyBackup: withBackup, appliesOnStart: false };
  }
}
