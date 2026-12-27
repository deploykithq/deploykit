/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import {
  acquireDeployLock,
  releaseDeployLock,
} from "@/shared/infrastructure/deployments/deploy-lock";
import { getProjectRoleByComposeId } from "@/modules/projects/projects.api";
import { aesSecretBox as secrets } from "@/shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { AddStackDomainHandler } from "@/modules/compose/application/commands/add-stack-domain.handler";
import { CreateStackHandler } from "@/modules/compose/application/commands/create-stack.handler";
import { DeleteStackHandler } from "@/modules/compose/application/commands/delete-stack.handler";
import { DeployStackHandler } from "@/modules/compose/application/commands/deploy-stack.handler";
import { DeployTemplateHandler } from "@/modules/compose/application/commands/deploy-template.handler";
import { RemoveStackDomainHandler } from "@/modules/compose/application/commands/remove-stack-domain.handler";
import { RunStackHandler } from "@/modules/compose/application/commands/run-stack.handler";
import { UpdateComposeFileHandler } from "@/modules/compose/application/commands/update-compose-file.handler";
import { UpdateStackEnvironmentHandler } from "@/modules/compose/application/commands/update-stack-environment.handler";
import { RunDeploymentHandler } from "@/modules/compose/application/jobs/run-deployment.handler";
import { GetContainerLogsHandler } from "@/modules/compose/application/queries/get-container-logs.handler";
import { GetStackHandler } from "@/modules/compose/application/queries/get-stack.handler";
import { ListStackContainersHandler } from "@/modules/compose/application/queries/list-stack-containers.handler";
import { ListStackDeploymentsHandler } from "@/modules/compose/application/queries/list-stack-deployments.handler";
import { BrowseTemplatesHandler } from "@/modules/compose/application/queries/browse-templates.handler";
import { ListStacksHandler } from "@/modules/compose/application/queries/list-stacks.handler";
import { StackLauncher } from "@/modules/compose/application/stack-launcher";
import { DrizzleStackDomainRepository } from "@/modules/compose/infrastructure/persistence/drizzle-stack-domain.repository";
import { DrizzleStackReadModel } from "@/modules/compose/infrastructure/persistence/drizzle-stack.read-model";
import { DrizzleStackRepository } from "@/modules/compose/infrastructure/persistence/drizzle-stack.repository";
import { BullmqStackDeployments } from "@/modules/compose/infrastructure/runtime/bullmq-stack-deployments";
import { startWorker } from "@/modules/compose/infrastructure/runtime/compose-deploy.worker";
import { DockerStackRuntime } from "@/modules/compose/infrastructure/runtime/docker-stack-runtime";
import { LiveDeploymentReports } from "@/modules/compose/infrastructure/runtime/live-deployment-reports";
import { notifierDeploymentNews as news } from "@/modules/compose/infrastructure/runtime/notifier-deployment-news";
import { registryTemplateCatalog as templates } from "@/modules/compose/infrastructure/runtime/registry-template-catalog";
import { registryTemplateGallery as gallery } from "@/modules/compose/infrastructure/runtime/registry-template-gallery";
import { serverHostnames as hostnames } from "@/modules/compose/infrastructure/runtime/server-hostnames";
import { yamlComposeFiles as files } from "@/modules/compose/infrastructure/runtime/yaml-compose-files";
import { createComposeRouter } from "@/modules/compose/infrastructure/trpc/compose.router";
import { createTemplatesRouter } from "@/modules/compose/infrastructure/trpc/templates.router";

import type { StackAccess } from "@/modules/compose/domain/stack-access";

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
} from "@/modules/compose/infrastructure/runtime/startup-checks";
