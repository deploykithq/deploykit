import type { Actor } from "../../../../shared/application/actor";
import type { SshKeyChanges } from "../../domain/ssh-key.entity";

export class UpdateSshKeyCommand {
  constructor(
    public readonly actor: Actor,
    public readonly keyId: string,
    public readonly changes: SshKeyChanges,
  ) {}
}
