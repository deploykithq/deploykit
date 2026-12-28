import type { BackupSchedule } from "@/modules/game-servers/domain/backup-schedule";
import type { GameServerRepository } from "@/modules/game-servers/domain/game-server.repository";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { PlanBackupsCommand } from "./plan-backups.command";

export class PlanBackupsHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly servers: GameServerRepository,
    private readonly schedule: BackupSchedule,
    private readonly audit: GameServerAudit,
  ) {}

  async execute({ actor, serverId, plan }: PlanBackupsCommand): Promise<void> {
    const server = await this.finder.findOperable(actor, serverId);
    const cron = plan.cron?.trim() || null;
    server.planBackups({ enabled: plan.enabled, cron, retention: plan.retention });
    if (cron) this.schedule.assertValid(cron);
    await this.servers.save(server);
    await this.schedule.apply(server);
    await this.audit.record(actor, server, "game_server.update_backup_config", {
      backupEnabled: plan.enabled,
      backupCron: cron,
      backupRetention: plan.retention,
    });
  }
}
