import type { Actor } from "../../../../shared/application/actor";

export class PlanBackupsCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly plan: { enabled: boolean; cron?: string; retention: number },
  ) {}
}
