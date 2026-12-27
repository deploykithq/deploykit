import {
  getProjectRoleByAppId,
  getProjectRoleByComposeId,
  getProjectRoleByDbId,
} from "@/modules/projects/projects.api";

import type { TaskAccess } from "@/modules/tasks/domain/task-access";

const ROLE_BY = {
  application: getProjectRoleByAppId,
  compose: getProjectRoleByComposeId,
  database: getProjectRoleByDbId,
};

export const projectTaskAccess: TaskAccess = {
  roleOn: (user, { kind, id }) => ROLE_BY[kind](user, id),
};
