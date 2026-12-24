import { DomainError } from "../../../shared/domain/errors";
import { canOperate, isAdmin } from "../domain/project-role";

import type { Actor } from "../../../shared/application/actor";
import type { ProjectAccess } from "../domain/project-access";

export const requireOperator = async (
  access: ProjectAccess,
  actor: Actor,
  projectId: string,
): Promise<void> => {
  if (!canOperate(await access.roleIn(actor.user, projectId))) {
    throw new DomainError("FORBIDDEN", "Operator access required for this project");
  }
};

export const requireAdmin = async (
  access: ProjectAccess,
  actor: Actor,
  projectId: string,
  message = "Admin access required to manage project members",
): Promise<void> => {
  if (!isAdmin(await access.roleIn(actor.user, projectId))) {
    throw new DomainError("FORBIDDEN", message);
  }
};
