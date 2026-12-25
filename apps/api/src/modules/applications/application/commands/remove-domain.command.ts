import type { Actor } from "../../../../shared/application/actor";

export class RemoveDomainCommand {
  constructor(
    public readonly actor: Actor,
    public readonly domainId: string,
  ) {}
}
