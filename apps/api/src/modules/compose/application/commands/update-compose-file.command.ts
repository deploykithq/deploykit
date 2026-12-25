import type { Actor } from "../../../../shared/application/actor";

export class UpdateComposeFileCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly composeFile: string,
  ) {}
}
