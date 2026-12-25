import type { Actor } from "../../../../shared/application/actor";

export class ListStackContainersQuery {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
  ) {}
}
