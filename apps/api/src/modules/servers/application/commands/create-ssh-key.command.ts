import type { Actor } from "../../../../shared/application/actor";

export class CreateSshKeyCommand {
  constructor(
    public readonly actor: Actor,
    public readonly name: string,
    public readonly privateKey: string,
    public readonly description?: string,
  ) {}
}
