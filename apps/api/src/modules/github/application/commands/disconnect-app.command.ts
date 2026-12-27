import type { Actor } from "../../../../shared/application/actor";

export class DisconnectAppCommand {
  constructor(
    public readonly actor: Actor,
    public readonly appId: string,
    /** Whether the user knows that applications lose their access. */
    public readonly confirmed: boolean,
  ) {}
}
