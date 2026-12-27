import { findOperable } from "@/modules/compose/application/find-stack";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ComposeFiles } from "@/modules/compose/domain/compose-files";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";
import type { UpdateComposeFileCommand } from "./update-compose-file.command";

export class UpdateComposeFileHandler {
  constructor(
    private readonly access: StackAccess,
    private readonly stacks: StackRepository,
    private readonly files: ComposeFiles,
    private readonly audit: AuditLog<"compose.update", "compose">,
  ) {}

  async execute({ actor, stackId, composeFile }: UpdateComposeFileCommand): Promise<void> {
    const stack = await findOperable(this.access, this.stacks, actor, stackId);
    this.files.servicesOf(composeFile);
    stack.replaceComposeFile(composeFile);
    await this.stacks.save(stack);

    await this.audit.record(actor, {
      action: "compose.update",
      resourceType: "compose",
      resourceId: stack.id,
      resourceName: stack.name,
    });
  }
}
