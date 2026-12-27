import type { Actor } from "../../../../shared/application/actor";

export class RevokeApiTokenCommand {
  constructor(
    public readonly actor: Actor,
    public readonly tokenId: string,
  ) {}
}
