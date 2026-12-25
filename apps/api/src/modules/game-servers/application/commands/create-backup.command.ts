import type { Actor } from "../../../../shared/application/actor";

export class CreateBackupCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
  ) {}
}
