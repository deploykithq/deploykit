import { eq, or } from "drizzle-orm";

import { db } from "../../../../db/index";
import {
  applications,
  composeServices,
  databases,
  deployments,
  gameServers,
  taskRuns,
} from "../../../../db/schema/index";
import { canViewSecrets } from "../../../../shared/domain/project-role";
import {
  getProjectRole,
  getProjectRoleByAppId,
  getProjectRoleByComposeId,
  getProjectRoleByDbId,
} from "./drizzle-project-access";

import type { ProjectRole } from "../../../../shared/domain/project-role";

interface UserRefI {
  id: string;
  role: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONGEST_REF = 100;

/**
 * The project of an application, database, game server or stack, found by its
 * own id or by the id of its container.
 */
const findProjectIdByServiceRef = async (ref: string): Promise<string | null> => {
  const isUuid = UUID_RE.test(ref);
  const columns = { projectId: true } as const;
  const isIt = (table: typeof applications | typeof databases | typeof gameServers) =>
    isUuid ? or(eq(table.id, ref), eq(table.containerId, ref)) : eq(table.containerId, ref);

  const owner =
    (await db.query.applications.findFirst({ where: isIt(applications), columns })) ??
    (await db.query.databases.findFirst({ where: isIt(databases), columns })) ??
    (await db.query.gameServers.findFirst({ where: isIt(gameServers), columns }));
  if (owner) return owner.projectId;

  // A Compose stack owns many containers and stores none of their ids, so it
  // is only ever addressed by its own UUID. Its containers are reachable
  // because they carry the `deploykit.service=<stack id>` label.
  if (!isUuid) return null;
  const stack = await db.query.composeServices.findFirst({
    where: eq(composeServices.id, ref),
    columns,
  });
  return stack?.projectId ?? null;
};

/** The user's role in the project of a service; null too if there is none. */
export const serviceRole = async (user: UserRefI, ref: string): Promise<ProjectRole | null> => {
  if (ref.length === 0 || ref.length > LONGEST_REF) return null;
  const projectId = await findProjectIdByServiceRef(ref);
  return projectId ? getProjectRole(user, projectId) : null;
};

export const canViewService = async (user: UserRefI, ref: string): Promise<boolean> =>
  (await serviceRole(user, ref)) !== null;

/** Of a deployment or a run, which belongs to exactly one of these. */
const roleOnOwner = async (
  user: UserRefI,
  owner: {
    applicationId: string | null;
    composeServiceId: string | null;
    databaseId?: string | null;
  },
): Promise<ProjectRole | null> => {
  if (owner.applicationId) return getProjectRoleByAppId(user, owner.applicationId);
  if (owner.composeServiceId) return getProjectRoleByComposeId(user, owner.composeServiceId);
  return owner.databaseId ? getProjectRoleByDbId(user, owner.databaseId) : null;
};

export const canViewDeployment = async (user: UserRefI, id: string): Promise<boolean> => {
  // PostgreSQL throws when it compares anything else with a uuid.
  if (!UUID_RE.test(id)) return false;
  const deployment = await db.query.deployments.findFirst({
    where: eq(deployments.id, id),
    columns: { applicationId: true, composeServiceId: true },
  });
  return !!deployment && (await roleOnOwner(user, deployment)) !== null;
};

/**
 * Whether the user may watch what a run prints. It takes `canViewSecrets`, not
 * plain membership: a migration can print a connection string, so it is the
 * same class of data as the stored output and as env vars.
 */
export const canViewTaskRun = async (user: UserRefI, id: string): Promise<boolean> => {
  if (!UUID_RE.test(id)) return false;
  const run = await db.query.taskRuns.findFirst({
    where: eq(taskRuns.id, id),
    columns: { applicationId: true, composeServiceId: true, databaseId: true },
  });
  return !!run && canViewSecrets(await roleOnOwner(user, run));
};
