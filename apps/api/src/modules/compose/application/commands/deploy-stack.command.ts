import type { Actor } from "@/shared/application/actor";
import type { DeployMode } from "@/modules/compose/domain/stack-deployments";

export class DeployStackCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly mode: DeployMode,
  ) {}
}
