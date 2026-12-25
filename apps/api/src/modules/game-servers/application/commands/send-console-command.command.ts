import type { Actor } from "../../../../shared/application/actor";

export class SendConsoleCommandCommand {
  constructor(
    public readonly actor: Actor,
    public readonly serverId: string,
    public readonly line: string,
  ) {}
}
