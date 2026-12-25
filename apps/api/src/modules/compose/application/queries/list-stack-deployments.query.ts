import type { Actor } from "../../../../shared/application/actor";

export class ListStackDeploymentsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly limit: number,
  ) {}
}
