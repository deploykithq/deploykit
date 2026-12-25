import { findOperable } from "../find-stack";

import type { AuditLog } from "../../../../shared/application/audit.port";
import type { StackAccess } from "../../domain/stack-access";
import type { StackRepository } from "../../domain/stack.repository";
import type { StackLauncher } from "../stack-launcher";
import type { DeployStackCommand } from "./deploy-stack.command";

export class DeployStackHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly launcher: StackLauncher,
    private readonly audit: AuditLog<"compose.deploy", "compose">,
  ) {}

  async execute({ actor, stackId, mode }: DeployStackCommand): Promise<{ deploymentId: string }> {
    const stack = await findOperable(this.access, this.stacks, actor, stackId);
    const deploymentId = await this.launcher.launch(stack, mode);

    await this.audit.record(actor, {
      action: "compose.deploy",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
      metadata: { mode },
    });
    return { deploymentId };
  }
}
