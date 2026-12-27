import type { Actor } from "../../../../shared/application/actor";

export class ResetPasswordCommand {
  constructor(
    public readonly actor: Actor,
    public readonly userId: string,
    public readonly newPassword: string,
  ) {}
}
