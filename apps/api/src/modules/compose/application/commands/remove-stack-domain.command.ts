import type { Actor } from "../../../../shared/application/actor";

export class RemoveStackDomainCommand {
  constructor(
    public readonly actor: Actor,
    public readonly domainId: string,
  ) {}
}
