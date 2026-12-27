import { router } from "../trpc";
import { authRouter } from "./auth";
import { userRouter } from "./user";
import { taskRouter } from "../modules/tasks/tasks.module";
import { logsRouter } from "./logs";
import { configRouter } from "./config";
import { auditRouter } from "./audit";
import { githubRouter } from "../modules/github/github.module";
import { serverRouter, sshKeyRouter } from "../modules/servers/servers.module";
import { statusRouter } from "./status";
import { composeRouter } from "../modules/compose/compose.module";
import { metricsRouter } from "./metrics";
import { templateRouter } from "./template";
import { databaseRouter } from "../modules/databases/databases.module";
import { dashboardRouter } from "./dashboard";
import { applicationRouter } from "../modules/applications/applications.module";
import { gameServerRouter } from "../modules/game-servers/game-servers.module";
import { settingsRouter } from "./settings";
import { apiTokenRouter } from "./api-token";
import { notificationRouter } from "./notification";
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
