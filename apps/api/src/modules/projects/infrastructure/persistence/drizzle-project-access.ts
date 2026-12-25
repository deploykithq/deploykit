import { and, eq } from "drizzle-orm";

import { db } from "../../../../db/index";
import {
  applications,
  composeServices,
  databases,
  gameServers,
  projectMembers,
} from "../../../../db/schema/index";
import { isGlobalAdmin } from "../../../../shared/domain/project-role";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { ProjectRole } from "../../../../shared/domain/project-role";

interface UserRefI {
  id: string;
  role: string;
}

/**
 * Returns the effective role for a user within a specific project,
 * or null when the user has no access to that project at all.
 *
 * Rules:
 *  1. Global admin → always admin (superadmin, cannot be downgraded per-project)
 *  2. If user has a project_members entry → use that role
 *  3. Otherwise → no access (membership is required; the global role only
 *     gates instance-level actions such as creating projects or servers)
 */
export const getProjectRole = async (
  user: UserRefI,
  projectId: string,
): Promise<ProjectRole | null> => {
  if (isGlobalAdmin(user)) return "admin";

  const member = await db.query.projectMembers.findFirst({
    where: and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, user.id)),
  });
  return member ? (member.role as ProjectRole) : null;
};

/** Resolves the role from a resource, by looking up the project that owns it. */
const roleThrough =
  (findOwner: (resourceId: string) => Promise<{ projectId: string } | undefined>) =>
  async (user: UserRefI, resourceId: string): Promise<ProjectRole | null> => {
    if (isGlobalAdmin(user)) return "admin";
    const owner = await findOwner(resourceId);
    return owner ? getProjectRole(user, owner.projectId) : null;
  };

const columns = { projectId: true } as const;

export const getProjectRoleByAppId = roleThrough((id) =>
  db.query.applications.findFirst({ where: eq(applications.id, id), columns }),
);
export const getProjectRoleByDbId = roleThrough((id) =>
  db.query.databases.findFirst({ where: eq(databases.id, id), columns }),
);
export const getProjectRoleByGameServerId = roleThrough((id) =>
  db.query.gameServers.findFirst({ where: eq(gameServers.id, id), columns }),
);
export const getProjectRoleByComposeId = roleThrough((id) =>
  db.query.composeServices.findFirst({ where: eq(composeServices.id, id), columns }),
);

/** Projects the user is a member of. Empty for a global admin, who sees them all. */
export const getAccessibleProjectIds = async (user: Pick<UserRefI, "id">): Promise<string[]> => {
  const memberships = await db.query.projectMembers.findMany({
    where: eq(projectMembers.userId, user.id),
    columns,
  });
  return memberships.map((m) => m.projectId);
};

export const projectAccess: ProjectAccess = {
  roleIn: getProjectRole,
  memberProjectIds: getAccessibleProjectIds,
};
