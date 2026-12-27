import type { Actor } from "../../../../shared/application/actor";

export class DeleteSshKeyCommand {
  constructor(
    public readonly actor: Actor,
    public readonly keyId: string,
  ) {}
}
