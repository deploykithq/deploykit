import type { Actor } from "../../../../shared/application/actor";

export class LogoutCommand {
  constructor(
    public readonly actor: Actor,
    public readonly refreshToken: string,
  ) {}
}
