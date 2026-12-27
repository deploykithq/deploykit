import { DomainError } from "@/shared/domain/errors";

import type { GameImages } from "@/modules/game-servers/domain/game-images";
import type { GameServerJobs } from "@/modules/game-servers/domain/game-server-jobs";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerRuntime } from "@/modules/game-servers/domain/game-server-runtime";
import type { BackupLauncher } from "@/modules/game-servers/application/backup-launcher";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { UpdateImageCommand } from "./update-image.command";

export class UpdateImageHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly images: GameImages,
    private readonly runtime: GameServerRuntime,
    private readonly backups: BackupLauncher,
    private readonly jobs: GameServerJobs,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({
    actor,
    serverId,
    safetyBackup,
  }: UpdateImageCommand): Promise<{ queued: boolean; appliesOnStart: boolean }> {
    const server = await this.finder.findOperable(actor, serverId);
    server.assertNotBusy();
    const check = await this.images.check(server);
    if (!check.available) throw new DomainError("BAD_REQUEST", "The image is already up to date");

    if (server.isBuilt) {
      const safety = safetyBackup
        ? await this.backups.launch(actor, server, "pre-image")
        : undefined;
      await this.runtime.setStatus(server, "provisioning");
      await this.jobs.updateImage(server.id, safety);
    } else if (check.specImage) {
      // Its first start pulls whatever the definition names.
      server.followImage(check.specImage);
      await this.servers.save(server);
    }
    await this.audit.record(actor, server, "game_server.image_update", {
      from: check.current,
      to: check.target,
      safetyBackup,
    });
    return { queued: server.isBuilt, appliesOnStart: !server.isBuilt };
  }
}
