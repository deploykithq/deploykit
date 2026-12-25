import type { Actor } from "../../../../shared/application/actor";

export type StackAction = "stop" | "start" | "restart";

export class RunStackCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly action: StackAction,
  ) {}
}
