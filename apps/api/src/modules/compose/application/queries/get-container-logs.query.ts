import type { Actor } from "../../../../shared/application/actor";

export class GetContainerLogsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly containerId: string,
    public readonly tail: number,
  ) {}
}
