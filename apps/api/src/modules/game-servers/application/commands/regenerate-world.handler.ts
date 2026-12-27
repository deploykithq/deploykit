import type { GameServerJobs } from "@/modules/game-servers/domain/game-server-jobs";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { GameWorlds } from "@/modules/game-servers/domain/game-worlds";
import type { BackupLauncher } from "@/modules/game-servers/application/backup-launcher";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { RegenerateWorldCommand } from "./regenerate-world.command";

/** Deletes the world so that the game generates another; mods and configs stay. */
export class RegenerateWorldHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly worlds: GameWorlds,
    private readonly runtime: GameServerRuntime,
    private readonly backups: BackupLauncher,
    private readonly jobs: GameServerJobs,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({
    actor,
    serverId,
    values: input,
  }: RegenerateWorldCommand): Promise<{ queued: boolean; appliesOnStart: boolean }> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertNotBusy();
    const values = await this.worlds.settingsFor(server, input);

    if (server.isBuilt) {
      // Not optional, and the job stores the values only once the world is gone.
      const safety = await this.backups.launch(actor, server, "pre-regenerate");
      await this.runtime.setStatus(server, "regenerating");
      await this.jobs.regenerateWorld(server.id, safety, values);
    } else {
      server.configure({ config: { ...server.config, ...values } });
      await this.servers.save(server);
    }
    await this.audit.record(actor, server, "game_server.world_regenerate", {
      keys: Object.keys(values),
    });
    return { queued: server.isBuilt, appliesOnStart: !server.isBuilt };
  }
}
