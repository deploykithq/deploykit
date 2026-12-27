import type { Actor } from "../../../../shared/application/actor";

export class SyncInstallationsCommand {
  constructor(
    public readonly actor: Actor,
    public readonly appId: string,
  ) {}
}
