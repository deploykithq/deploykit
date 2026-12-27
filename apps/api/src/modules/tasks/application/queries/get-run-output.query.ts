import type { Actor } from "../../../../shared/application/actor";

export class GetRunOutputQuery {
  constructor(
    public readonly actor: Actor,
    public readonly runId: string,
  ) {}
}
