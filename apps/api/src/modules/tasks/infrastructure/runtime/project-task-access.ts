import {
  getProjectRoleByAppId,
  getProjectRoleByComposeId,
  getProjectRoleByDbId,
} from "../../../../lib/permissions";

import type { TaskAccess } from "../../domain/task-access";

const ROLE_BY = {
  application: getProjectRoleByAppId,
  compose: getProjectRoleByComposeId,
  database: getProjectRoleByDbId,
};

export const projectTaskAccess: TaskAccess = {
  roleOn: (user, { kind, id }) => ROLE_BY[kind](user, id),
};
