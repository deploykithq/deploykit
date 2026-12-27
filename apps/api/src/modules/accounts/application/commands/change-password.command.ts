import type { Actor } from "../../../../shared/application/actor";

export class ChangePasswordCommand {
  constructor(
    public readonly actor: Actor,
    public readonly currentPassword: string,
    public readonly newPassword: string,
  ) {}
}
