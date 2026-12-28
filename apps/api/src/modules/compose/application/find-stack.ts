import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate, canView } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectRole } from "@/shared/domain/project-role";
import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { Stack } from "@/modules/compose/domain/stack.entity";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";

export const stackNotFound = () => new DomainError("NOT_FOUND", "Compose service not found");

/** The caller's role. Whoever has none cannot tell whether the stack exists. */
export const requireRole = async (
  access: StackAccess,
  actor: Actor,
  stackId: string,
): Promise<ProjectRole> => {
  const role = await access.roleOn(actor.user, stackId);
  if (!role || !canView(role)) throw stackNotFound();
  return role;
};

/** Whatever the role, a global admin's says nothing of whether it exists. */
export const findStack = async (stacks: StackRepository, stackId: string): Promise<Stack> => {
  const stack = await stacks.findById(stackId);
  if (!stack) throw stackNotFound();
  return stack;
};

/** For what takes a project operator. */
export const findOperable = async (
  access: StackAccess,
  stacks: StackRepository,
  actor: Actor,
  stackId: string,
): Promise<Stack> => {
  assertCanOperate(await requireRole(access, actor, stackId));
  return findStack(stacks, stackId);
};
