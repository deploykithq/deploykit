import { canViewSecrets } from "@/shared/domain/project-role";
import { requireRole, stackNotFound } from "@/modules/compose/application/find-stack";

import type { ProjectRole } from "@/shared/domain/project-role";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { ComposeFiles } from "@/modules/compose/domain/compose-files";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { StackMount } from "@/modules/compose/domain/stack.entity";
import type { GetStackQuery } from "./get-stack.query";
import type { StackDetail, StackReadModel } from "./stack.read-model";

/** What the stack is made of only for those who may see its secrets. */
export type StackWithRole<TDetail> = Omit<TDetail, keyof StackDetail> & {
  composeFile: string | null;
  mounts: StackMount[] | null;
  envVars: Record<string, string>;
  canViewEnv: boolean;
  services: string[];
  projectRole: ProjectRole;
};

export class GetStackHandler<TDetail extends StackDetail> {
  constructor(
    private readonly access: StackAccess,
    private readonly files: ComposeFiles,
    private readonly secrets: SecretBox,
    private readonly views: StackReadModel<unknown, TDetail, unknown>,
  ) {}

  async execute({ actor, stackId }: GetStackQuery): Promise<StackWithRole<TDetail>> {
    const projectRole = await requireRole(this.access, actor, stackId);
    const detail = await this.views.find(stackId);
    if (!detail) throw stackNotFound();

    const showSecrets = canViewSecrets(projectRole);
    const { envVars, composeFile, mounts, ...stack } = detail;
    return {
      ...stack,
      composeFile: showSecrets ? composeFile : null,
      mounts: showSecrets ? mounts : null,
      envVars: showSecrets && envVars ? this.secrets.openEnvironment(envVars) : {},
      canViewEnv: showSecrets,
      services: this.files.servicesOf(composeFile),
      projectRole,
    };
  }
}
