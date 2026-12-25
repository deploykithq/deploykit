import type { Actor } from "../../../../shared/application/actor";

export class ListApplicationInstancesQuery {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
