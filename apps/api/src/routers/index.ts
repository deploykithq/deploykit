import { router } from "../trpc";
import { configRouter } from "../modules/config/config.module";
import {
  auditRouter,
  dashboardRouter,
  logsRouter,
  metricsRouter,
  statusRouter,
} from "../modules/monitoring/monitoring.module";
import { notificationRouter } from "../modules/notifications/notifications.module";
import { apiTokenRouter, authRouter, userRouter } from "../modules/accounts/accounts.module";
import { taskRouter } from "../modules/tasks/tasks.module";
import { githubRouter } from "../modules/github/github.module";
import { serverRouter, sshKeyRouter } from "../modules/servers/servers.module";
import { composeRouter, templateRouter } from "../modules/compose/compose.module";
import { databaseRouter } from "../modules/databases/databases.module";
import { applicationRouter } from "../modules/applications/applications.module";
import { gameServerRouter, settingsRouter } from "../modules/game-servers/game-servers.module";
import { projectRouter, projectMemberRouter } from "../modules/projects/projects.module";

export const appRouter = router({
  auth: authRouter,
  apiToken: apiTokenRouter,
  project: projectRouter,
  application: applicationRouter,
  database: databaseRouter,
  gameServer: gameServerRouter,
  settings: settingsRouter,
  server: serverRouter,
  sshKey: sshKeyRouter,
  github: githubRouter,
  user: userRouter,
  audit: auditRouter,
  metrics: metricsRouter,
  notification: notificationRouter,
  dashboard: dashboardRouter,
  projectMember: projectMemberRouter,
  template: templateRouter,
  compose: composeRouter,
  status: statusRouter,
  logs: logsRouter,
  task: taskRouter,
  config: configRouter,
});

export type AppRouter = typeof appRouter;
