import type { Actor } from "../../../../shared/application/actor";

export class SetMaintenanceCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly enabled: boolean,
    public readonly message?: string,
  ) {}
}
