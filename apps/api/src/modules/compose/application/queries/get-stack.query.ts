import type { Actor } from "../../../../shared/application/actor";

export class GetStackQuery {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
  ) {}
}
