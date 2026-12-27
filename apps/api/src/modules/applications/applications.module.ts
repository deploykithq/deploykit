/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import {
  acquireDeployLock,
  releaseDeployLock,
} from "../../shared/infrastructure/deployments/deploy-lock";
import { getProjectRole, getProjectRoleByAppId } from "../projects/projects.api";
import { aesSecretBox as secrets } from "../../shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "../../shared/infrastructure/audit/audit.adapter";
import { deploymentLog } from "../../shared/infrastructure/deployments/deployment-log";
import { repeat } from "../../shared/infrastructure/schedule";
import { AddDomainHandler } from "./application/commands/add-domain.handler";
import { ClosePreviewHandler } from "./application/commands/close-preview.handler";
import { CreateApplicationHandler } from "./application/commands/create-application.handler";
import { DeleteApplicationHandler } from "./application/commands/delete-application.handler";
import { DeletePreviewHandler } from "./application/commands/delete-preview.handler";
import { DeployApplicationHandler } from "./application/commands/deploy-application.handler";
import { DeployBranchHandler } from "./application/commands/deploy-branch.handler";
import { DeployCommitHandler } from "./application/commands/deploy-commit.handler";
import { OpenPreviewHandler } from "./application/commands/open-preview.handler";
import { RemoveDomainHandler } from "./application/commands/remove-domain.handler";
import { RollbackApplicationHandler } from "./application/commands/rollback-application.handler";
import { SetMaintenanceHandler } from "./application/commands/set-maintenance.handler";
import { StartApplicationHandler } from "./application/commands/start-application.handler";
import { StopApplicationHandler } from "./application/commands/stop-application.handler";
import { UpdateApplicationHandler } from "./application/commands/update-application.handler";
import { UpdateEnvironmentHandler } from "./application/commands/update-environment.handler";
import { AutoscaleHandler } from "./application/jobs/autoscale.handler";
import { HealthChecker } from "./application/jobs/health-checker";
import { RunDeploymentHandler } from "./application/jobs/run-deployment.handler";
import { CommitDeployer } from "./application/commit-deployer";
import { DeploymentLauncher } from "./application/deployment-launcher";
import { GetApplicationLogsHandler } from "./application/queries/get-application-logs.handler";
import { GetApplicationStatsHandler } from "./application/queries/get-application-stats.handler";
import { GetApplicationHandler } from "./application/queries/get-application.handler";
import { ListApplicationInstancesHandler } from "./application/queries/list-application-instances.handler";
import { ListDeploymentsHandler } from "./application/queries/list-deployments.handler";
import { ListPreviewsHandler } from "./application/queries/list-previews.handler";
import { DrizzleApplicationReadModel } from "./infrastructure/persistence/drizzle-application.read-model";
import { DrizzleApplicationRepository } from "./infrastructure/persistence/drizzle-application.repository";
import { DrizzleDeploymentRepository } from "./infrastructure/persistence/drizzle-deployment.repository";
import { DrizzleDomainRepository } from "./infrastructure/persistence/drizzle-domain.repository";
import { DrizzleScalingLog } from "./infrastructure/persistence/drizzle-scaling-log";
import { BullmqDeploymentQueue } from "./infrastructure/runtime/bullmq-deployment-queue";
import { startWorker } from "./infrastructure/runtime/deploy.worker";
import { DockerApplicationRuntime } from "./infrastructure/runtime/docker-application-runtime";
import { GithubAppConnections } from "./infrastructure/runtime/github-app-connections";
import { githubCommitReports as reports } from "./infrastructure/runtime/github-commit-reports";
import { networkHealthProbe } from "./infrastructure/runtime/network-health-probe";
import { notifierDeploymentNews as news } from "./infrastructure/runtime/notifier-deployment-news";
import { socketStatusEvents as events } from "./infrastructure/runtime/socket-status-events";
import { TraefikMaintenancePage } from "./infrastructure/runtime/traefik-maintenance-page";
import { trivyImageScanner as scanner } from "./infrastructure/runtime/trivy-image-scanner";
import { prewarmTrivyDb } from "./infrastructure/runtime/trivy-scanner";
import { GitSourceCode } from "./infrastructure/source/git-source-code";
import { createApplicationsRouter } from "./infrastructure/trpc/applications.router";

import type { ApplicationAccess } from "./domain/application-access";

const access: ApplicationAccess = { roleIn: getProjectRole, roleOn: getProjectRoleByAppId };
const audit = createAuditLog(db);
const applications = new DrizzleApplicationRepository(db);
const deployments = new DrizzleDeploymentRepository(db);
const domains = new DrizzleDomainRepository(db);
const views = new DrizzleApplicationReadModel(db);
const runtime = new DockerApplicationRuntime();
const page = new TraefikMaintenancePage();
const queue = new BullmqDeploymentQueue();
const github = new GithubAppConnections();
const launcher = new DeploymentLauncher(applications, deployments, queue);

export const applicationRouter = createApplicationsRouter({
  get: new GetApplicationHandler(access, views, secrets),
  create: new CreateApplicationHandler(access, applications, secrets, github, audit),
  update: new UpdateApplicationHandler(access, applications, secrets, github, audit),
  delete: new DeleteApplicationHandler(access, applications, runtime, page, audit),
  updateEnvironment: new UpdateEnvironmentHandler(access, applications, secrets, audit),
  addDomain: new AddDomainHandler(access, applications, domains, page, audit),
  removeDomain: new RemoveDomainHandler(access, applications, domains, page, audit),
  deploy: new DeployApplicationHandler(access, applications, launcher, audit),
  deployBranch: new DeployBranchHandler(access, applications, launcher, audit),
  rollback: new RollbackApplicationHandler(
    access,
    applications,
    deployments,
    domains,
    secrets,
    runtime,
    queue,
    events,
    audit,
  ),
  start: new StartApplicationHandler(access, applications, runtime, audit),
  stop: new StopApplicationHandler(access, applications, runtime, audit),
  setMaintenance: new SetMaintenanceHandler(access, applications, domains, page, audit),
  logs: new GetApplicationLogsHandler(access, applications, runtime),
  stats: new GetApplicationStatsHandler(access, applications, runtime),
  instances: new ListApplicationInstancesHandler(access, applications, runtime),
  listDeployments: new ListDeploymentsHandler(access, views),
  listPreviews: new ListPreviewsHandler(access, views),
  deletePreview: new DeletePreviewHandler(access, applications, runtime, audit),
});

/** For webhooks. */
const deployer = new CommitDeployer(applications, deployments, queue, reports);
export const deployCommit = new DeployCommitHandler(applications, deployer);
export const openPreview = new OpenPreviewHandler(applications, domains, deployer, reports);
export const closePreview = new ClosePreviewHandler(applications, runtime, reports);

export const startAutoscaleScheduler = (): void => {
  const job = new AutoscaleHandler(applications, domains, runtime, new DrizzleScalingLog(db));
  repeat({ name: "autoscaler", firstAfter: 15, every: 30, run: () => job.execute() });
};

export const startDeployWorker = (): void =>
  startWorker(
    new RunDeploymentHandler(
      applications,
      deployments,
      domains,
      secrets,
      new GitSourceCode(),
      scanner,
      runtime,
      new HealthChecker(networkHealthProbe),
      { acquire: acquireDeployLock, release: releaseDeployLock },
      { of: (deploymentId) => deploymentLog(db, deploymentId, "buildLogs") },
      events,
      reports,
      news,
    ),
  );

/** So that the first deployment to be scanned does not wait for its database. */
export const prewarmImageScanner = (): void => {
  if (scanner.isOnByDefault) prewarmTrivyDb();
};
