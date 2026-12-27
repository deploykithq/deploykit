/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import {
  acquireDeployLock,
  releaseDeployLock,
} from "../../shared/infrastructure/deployments/deploy-lock";
import { getProjectRoleByComposeId } from "../projects/projects.api";
import { aesSecretBox as secrets } from "../../shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "../../shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "../projects/projects.api";
import { AddStackDomainHandler } from "./application/commands/add-stack-domain.handler";
import { CreateStackHandler } from "./application/commands/create-stack.handler";
import { DeleteStackHandler } from "./application/commands/delete-stack.handler";
import { DeployStackHandler } from "./application/commands/deploy-stack.handler";
import { DeployTemplateHandler } from "./application/commands/deploy-template.handler";
import { RemoveStackDomainHandler } from "./application/commands/remove-stack-domain.handler";
import { RunStackHandler } from "./application/commands/run-stack.handler";
import { UpdateComposeFileHandler } from "./application/commands/update-compose-file.handler";
import { UpdateStackEnvironmentHandler } from "./application/commands/update-stack-environment.handler";
import { RunDeploymentHandler } from "./application/jobs/run-deployment.handler";
import { GetContainerLogsHandler } from "./application/queries/get-container-logs.handler";
import { GetStackHandler } from "./application/queries/get-stack.handler";
import { ListStackContainersHandler } from "./application/queries/list-stack-containers.handler";
import { ListStackDeploymentsHandler } from "./application/queries/list-stack-deployments.handler";
import { BrowseTemplatesHandler } from "./application/queries/browse-templates.handler";
import { ListStacksHandler } from "./application/queries/list-stacks.handler";
import { StackLauncher } from "./application/stack-launcher";
import { DrizzleStackDomainRepository } from "./infrastructure/persistence/drizzle-stack-domain.repository";
import { DrizzleStackReadModel } from "./infrastructure/persistence/drizzle-stack.read-model";
import { DrizzleStackRepository } from "./infrastructure/persistence/drizzle-stack.repository";
import { BullmqStackDeployments } from "./infrastructure/runtime/bullmq-stack-deployments";
import { startWorker } from "./infrastructure/runtime/compose-deploy.worker";
import { DockerStackRuntime } from "./infrastructure/runtime/docker-stack-runtime";
import { LiveDeploymentReports } from "./infrastructure/runtime/live-deployment-reports";
import { notifierDeploymentNews as news } from "./infrastructure/runtime/notifier-deployment-news";
import { registryTemplateCatalog as templates } from "./infrastructure/runtime/registry-template-catalog";
import { registryTemplateGallery as gallery } from "./infrastructure/runtime/registry-template-gallery";
import { serverHostnames as hostnames } from "./infrastructure/runtime/server-hostnames";
import { yamlComposeFiles as files } from "./infrastructure/runtime/yaml-compose-files";
import { createComposeRouter } from "./infrastructure/trpc/compose.router";
import { createTemplatesRouter } from "./infrastructure/trpc/templates.router";

import type { StackAccess } from "./domain/stack-access";

const access: StackAccess = { ...projectAccess, roleOn: getProjectRoleByComposeId };
const audit = createAuditLog(db);
const stacks = new DrizzleStackRepository(db);
const domains = new DrizzleStackDomainRepository(db);
const views = new DrizzleStackReadModel(db);
const runtime = new DockerStackRuntime();
const launcher = new StackLauncher(new BullmqStackDeployments(db));

export const composeRouter = createComposeRouter({
  run: new RunStackHandler(access, stacks, runtime, audit),
  list: new ListStacksHandler(access, views),
  byId: new GetStackHandler(access, files, secrets, views),
  containers: new ListStackContainersHandler(access, stacks, runtime),
  containerLogs: new GetContainerLogsHandler(access, stacks, runtime),
  deployments: new ListStackDeploymentsHandler(access, views),
  create: new CreateStackHandler(access, stacks, files, audit),
  deployFromTemplate: new DeployTemplateHandler(
    access,
    stacks,
    domains,
    files,
    templates,
    hostnames,
    secrets,
    launcher,
    audit,
  ),
  updateComposeFile: new UpdateComposeFileHandler(access, stacks, files, audit),
  updateEnvVars: new UpdateStackEnvironmentHandler(access, stacks, secrets, audit),
  addDomain: new AddStackDomainHandler(access, stacks, domains, files, audit),
  removeDomain: new RemoveStackDomainHandler(access, domains, audit),
  deploy: new DeployStackHandler(access, stacks, launcher, audit),
  delete: new DeleteStackHandler(access, stacks, runtime, audit),
});

export const templateRouter = createTemplatesRouter(gallery, new BrowseTemplatesHandler(gallery));

export const startComposeDeployWorker = (): void =>
  startWorker(
    new RunDeploymentHandler(
      stacks,
      domains,
      secrets,
      runtime,
      { acquire: acquireDeployLock, release: releaseDeployLock },
      new LiveDeploymentReports(db),
      news,
    ),
  );

export {
  checkComposeSupport,
  checkTemplateRegistry,
} from "./infrastructure/runtime/startup-checks";
