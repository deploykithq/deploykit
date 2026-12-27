/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { aesSecretBox as secretBox } from "../../shared/infrastructure/aes-secret-box";
import { createAuditLog } from "../../shared/infrastructure/audit.adapter";
import { projectAccess } from "../projects/infrastructure/persistence/drizzle-project-access";
import { repeatDaily } from "../../shared/infrastructure/schedule";
import { CheckServerHealthHandler } from "./application/commands/check-server-health.handler";
import { CreateLocalServerHandler } from "./application/commands/create-local-server.handler";
import { CreateServerHandler } from "./application/commands/create-server.handler";
import { CreateSshKeyHandler } from "./application/commands/create-ssh-key.handler";
import { DeleteServerHandler } from "./application/commands/delete-server.handler";
import { DeleteSshKeyHandler } from "./application/commands/delete-ssh-key.handler";
import { InstallDockerHandler } from "./application/commands/install-docker.handler";
import { TestConnectionHandler } from "./application/commands/test-connection.handler";
import { UpdateServerHandler } from "./application/commands/update-server.handler";
import { UpdateSshKeyHandler } from "./application/commands/update-ssh-key.handler";
import { GetServerHandler } from "./application/queries/get-server.handler";
import { GetSshKeyHandler } from "./application/queries/get-ssh-key.handler";
import { ListServersHandler } from "./application/queries/list-servers.handler";
import { DrizzleServerReadModel } from "./infrastructure/persistence/drizzle-server.read-model";
import { DrizzleServerRepository } from "./infrastructure/persistence/drizzle-server.repository";
import { DrizzleSshKeyRepository } from "./infrastructure/persistence/drizzle-ssh-key.repository";
import { dockerImageCleaner as images } from "./infrastructure/runtime/docker-image-cleaner";
import { cleanImagesNightly } from "./infrastructure/runtime/nightly-image-cleanup";
import { ssh2KeyMaker as maker } from "./infrastructure/runtime/ssh2-key-maker";
import { sshServerHost as host } from "./infrastructure/runtime/ssh-server-host";
import { createServersRouter } from "./infrastructure/trpc/servers.router";
import { createSshKeysRouter } from "./infrastructure/trpc/ssh-keys.router";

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
