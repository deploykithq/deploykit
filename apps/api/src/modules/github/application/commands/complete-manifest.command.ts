import type { Actor } from "../../../../shared/application/actor";

export class CompleteManifestCommand {
  constructor(
    public readonly actor: Actor,
    public readonly code: string,
    public readonly state: string,
  ) {}
}
