/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { getProjectRole, getProjectRoleByDbId } from "../projects/projects.api";
import { createAuditLog } from "../../shared/infrastructure/audit/audit.adapter";
import { CreateDatabaseHandler } from "./application/commands/create-database.handler";
import { DeleteBackupHandler } from "./application/commands/delete-backup.handler";
import { DeleteDatabaseHandler } from "./application/commands/delete-database.handler";
import { RestoreBackupHandler } from "./application/commands/restore-backup.handler";
import { StartDatabaseHandler } from "./application/commands/start-database.handler";
import { StopDatabaseHandler } from "./application/commands/stop-database.handler";
import { TriggerBackupHandler } from "./application/commands/trigger-backup.handler";
import { UpdateBackupConfigHandler } from "./application/commands/update-backup-config.handler";
import { RunBackupHandler } from "./application/jobs/run-backup.handler";
import { DatabaseProvisioner } from "./application/database-provisioner";
import { GetDatabaseStatsHandler } from "./application/queries/get-database-stats.handler";
import { GetDatabaseHandler } from "./application/queries/get-database.handler";
import { ListBackupsHandler } from "./application/queries/list-backups.handler";
import { DrizzleDatabaseRepository } from "./infrastructure/persistence/drizzle-database.repository";
import { aesPasswordVault as vault } from "./infrastructure/runtime/aes-password-vault";
import { startWorker } from "./infrastructure/runtime/backup.worker";
import { BullmqBackupScheduler } from "./infrastructure/runtime/bullmq-backup-scheduler";
import { DockerDatabaseRuntime } from "./infrastructure/runtime/docker-database-runtime";
import { dockerImageEngines as engines } from "./infrastructure/runtime/docker-image-engines";
import { LocalBackupFiles } from "./infrastructure/runtime/local-backup-files";
import { notifierBackupNews as news } from "./infrastructure/runtime/notifier-backup-news";
import { createDatabasesRouter } from "./infrastructure/trpc/databases.router";

import type { DatabaseAccess } from "./domain/database-access";

const access: DatabaseAccess = { roleIn: getProjectRole, roleOn: getProjectRoleByDbId };
const audit = createAuditLog(db);
const databases = new DrizzleDatabaseRepository(db);
const runtime = new DockerDatabaseRuntime();
const files = new LocalBackupFiles();
const scheduler = new BullmqBackupScheduler();
const provisioner = new DatabaseProvisioner(databases, runtime);

export const databaseRouter = createDatabasesRouter({
  get: new GetDatabaseHandler(access, databases, vault),
  create: new CreateDatabaseHandler(access, databases, vault, engines, provisioner, audit),
  delete: new DeleteDatabaseHandler(access, databases, runtime, scheduler, audit),
  start: new StartDatabaseHandler(access, databases, vault, runtime, provisioner, audit),
  stop: new StopDatabaseHandler(access, databases, runtime, audit),
  stats: new GetDatabaseStatsHandler(access, databases, runtime),
  updateBackupConfig: new UpdateBackupConfigHandler(access, databases, scheduler, audit),
  triggerBackup: new TriggerBackupHandler(access, databases, scheduler, audit),
  listBackups: new ListBackupsHandler(access, databases, files),
  deleteBackup: new DeleteBackupHandler(access, databases, files),
  restoreBackup: new RestoreBackupHandler(access, databases, files, audit),
});

export const startBackupWorker = (): void =>
  startWorker(new RunBackupHandler(databases, files, news));

export { restoreBackupSchedules } from "./infrastructure/runtime/backup-queue";
