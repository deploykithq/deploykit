/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { aesSecretBox as secretBox } from "@/shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { repeatDaily } from "@/shared/infrastructure/schedule";
import { CheckServerHealthHandler } from "@/modules/servers/application/commands/check-server-health.handler";
import { CreateLocalServerHandler } from "@/modules/servers/application/commands/create-local-server.handler";
import { CreateServerHandler } from "@/modules/servers/application/commands/create-server.handler";
import { CreateSshKeyHandler } from "@/modules/servers/application/commands/create-ssh-key.handler";
import { DeleteServerHandler } from "@/modules/servers/application/commands/delete-server.handler";
import { DeleteSshKeyHandler } from "@/modules/servers/application/commands/delete-ssh-key.handler";
import { InstallDockerHandler } from "@/modules/servers/application/commands/install-docker.handler";
import { TestConnectionHandler } from "@/modules/servers/application/commands/test-connection.handler";
import { UpdateServerHandler } from "@/modules/servers/application/commands/update-server.handler";
import { UpdateSshKeyHandler } from "@/modules/servers/application/commands/update-ssh-key.handler";
import { GetServerHandler } from "@/modules/servers/application/queries/get-server.handler";
import { GetSshKeyHandler } from "@/modules/servers/application/queries/get-ssh-key.handler";
import { ListServersHandler } from "@/modules/servers/application/queries/list-servers.handler";
import { DrizzleServerReadModel } from "@/modules/servers/infrastructure/persistence/drizzle-server.read-model";
import { DrizzleServerRepository } from "@/modules/servers/infrastructure/persistence/drizzle-server.repository";
import { DrizzleSshKeyRepository } from "@/modules/servers/infrastructure/persistence/drizzle-ssh-key.repository";
import { dockerImageCleaner as images } from "@/modules/servers/infrastructure/runtime/docker-image-cleaner";
import { cleanImagesNightly } from "@/modules/servers/infrastructure/runtime/nightly-image-cleanup";
import { ssh2KeyMaker as maker } from "@/modules/servers/infrastructure/runtime/ssh2-key-maker";
import { sshServerHost as host } from "@/modules/servers/infrastructure/runtime/ssh-server-host";
import { createServersRouter } from "@/modules/servers/infrastructure/trpc/servers.router";
import { createSshKeysRouter } from "@/modules/servers/infrastructure/trpc/ssh-keys.router";

const audit = createAuditLog(db);
const servers = new DrizzleServerRepository(db);
const keys = new DrizzleSshKeyRepository(db);
const views = new DrizzleServerReadModel(db);

export const serverRouter = createServersRouter({
  list: new ListServersHandler(projectAccess, views),
  images,
  byId: new GetServerHandler(views),
  create: new CreateServerHandler(servers, audit),
  createLocal: new CreateLocalServerHandler(servers, audit),
  update: new UpdateServerHandler(servers, audit),
  delete: new DeleteServerHandler(servers, audit),
  testConnection: new TestConnectionHandler(servers, host),
  healthCheck: new CheckServerHealthHandler(servers, host),
  installDocker: new InstallDockerHandler(servers, host),
});

export const sshKeyRouter = createSshKeysRouter({
  views,
  maker,
  byId: new GetSshKeyHandler(views),
  create: new CreateSshKeyHandler(keys, maker, secretBox, audit),
  update: new UpdateSshKeyHandler(keys, audit),
  delete: new DeleteSshKeyHandler(keys, audit),
});

export const startImageCleanupScheduler = (): void =>
  repeatDaily("image-cleanup", 3, () => cleanImagesNightly(images));
