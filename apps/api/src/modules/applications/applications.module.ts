/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import {
  acquireDeployLock,
  releaseDeployLock,
} from "@/shared/infrastructure/deployments/deploy-lock";
import { getProjectRole, getProjectRoleByAppId } from "@/modules/projects/projects.api";
import { aesSecretBox as secrets } from "@/shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { deploymentLog } from "@/shared/infrastructure/deployments/deployment-log";
import { repeat } from "@/shared/infrastructure/schedule";
import { AddDomainHandler } from "@/modules/applications/application/commands/add-domain.handler";
import { ClosePreviewHandler } from "@/modules/applications/application/commands/close-preview.handler";
import { CreateApplicationHandler } from "@/modules/applications/application/commands/create-application.handler";
import { DeleteApplicationHandler } from "@/modules/applications/application/commands/delete-application.handler";
import { DeletePreviewHandler } from "@/modules/applications/application/commands/delete-preview.handler";
import { DeployApplicationHandler } from "@/modules/applications/application/commands/deploy-application.handler";
import { DeployBranchHandler } from "@/modules/applications/application/commands/deploy-branch.handler";
import { DeployCommitHandler } from "@/modules/applications/application/commands/deploy-commit.handler";
import { OpenPreviewHandler } from "@/modules/applications/application/commands/open-preview.handler";
import { RemoveDomainHandler } from "@/modules/applications/application/commands/remove-domain.handler";
import { RollbackApplicationHandler } from "@/modules/applications/application/commands/rollback-application.handler";
import { SetMaintenanceHandler } from "@/modules/applications/application/commands/set-maintenance.handler";
import { StartApplicationHandler } from "@/modules/applications/application/commands/start-application.handler";
import { StopApplicationHandler } from "@/modules/applications/application/commands/stop-application.handler";
import { UpdateApplicationHandler } from "@/modules/applications/application/commands/update-application.handler";
import { UpdateEnvironmentHandler } from "@/modules/applications/application/commands/update-environment.handler";
import { AutoscaleHandler } from "@/modules/applications/application/jobs/autoscale.handler";
import { HealthChecker } from "@/modules/applications/application/jobs/health-checker";
import { RunDeploymentHandler } from "@/modules/applications/application/jobs/run-deployment.handler";
import { CommitDeployer } from "@/modules/applications/application/commit-deployer";
import { DeploymentLauncher } from "@/modules/applications/application/deployment-launcher";
import { GetApplicationLogsHandler } from "@/modules/applications/application/queries/get-application-logs.handler";
import { GetApplicationStatsHandler } from "@/modules/applications/application/queries/get-application-stats.handler";
import { GetApplicationHandler } from "@/modules/applications/application/queries/get-application.handler";
import { ListApplicationInstancesHandler } from "@/modules/applications/application/queries/list-application-instances.handler";
import { ListDeploymentsHandler } from "@/modules/applications/application/queries/list-deployments.handler";
import { ListPreviewsHandler } from "@/modules/applications/application/queries/list-previews.handler";
import { DrizzleApplicationReadModel } from "@/modules/applications/infrastructure/persistence/drizzle-application.read-model";
import { DrizzleApplicationRepository } from "@/modules/applications/infrastructure/persistence/drizzle-application.repository";
import { DrizzleDeploymentRepository } from "@/modules/applications/infrastructure/persistence/drizzle-deployment.repository";
import { DrizzleDomainRepository } from "@/modules/applications/infrastructure/persistence/drizzle-domain.repository";
import { DrizzleScalingLog } from "@/modules/applications/infrastructure/persistence/drizzle-scaling-log";
import { BullmqDeploymentQueue } from "@/modules/applications/infrastructure/runtime/bullmq-deployment-queue";
import { startWorker } from "@/modules/applications/infrastructure/runtime/deploy.worker";
import { DockerApplicationRuntime } from "@/modules/applications/infrastructure/runtime/docker-application-runtime";
import { GithubAppConnections } from "@/modules/applications/infrastructure/runtime/github-app-connections";
import { githubCommitReports as reports } from "@/modules/applications/infrastructure/runtime/github-commit-reports";
import { networkHealthProbe } from "@/modules/applications/infrastructure/runtime/network-health-probe";
import { notifierDeploymentNews as news } from "@/modules/applications/infrastructure/runtime/notifier-deployment-news";
import { socketStatusEvents as events } from "@/modules/applications/infrastructure/runtime/socket-status-events";
import { TraefikMaintenancePage } from "@/modules/applications/infrastructure/runtime/traefik-maintenance-page";
import { trivyImageScanner as scanner } from "@/modules/applications/infrastructure/runtime/trivy-image-scanner";
import { prewarmTrivyDb } from "@/modules/applications/infrastructure/runtime/trivy-scanner";
import { GitSourceCode } from "@/modules/applications/infrastructure/source/git-source-code";
import { createApplicationsRouter } from "@/modules/applications/infrastructure/trpc/applications.router";

import type { ApplicationAccess } from "@/modules/applications/domain/application-access";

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
