import { assertCanOperate, assertIsAdmin } from "../../../shared/domain/project-role";

import type { Actor } from "../../../shared/application/actor";
import type { ProjectAccess } from "../../../shared/domain/project-access";

export const requireOperator = async (
  access: ProjectAccess,
  actor: Actor,
  projectId: string,
): Promise<void> => {
  assertCanOperate(await access.roleIn(actor.user, projectId));
};

export const requireAdmin = async (
  access: ProjectAccess,
  actor: Actor,
  projectId: string,
  message = "Admin access required to manage project members",
): Promise<void> => {
  assertIsAdmin(await access.roleIn(actor.user, projectId), message);
};
