/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { getProjectRole, getProjectRoleByDbId } from "@/modules/projects/projects.api";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { CreateDatabaseHandler } from "@/modules/databases/application/commands/create-database.handler";
import { DeleteBackupHandler } from "@/modules/databases/application/commands/delete-backup.handler";
import { DeleteDatabaseHandler } from "@/modules/databases/application/commands/delete-database.handler";
import { RestoreBackupHandler } from "@/modules/databases/application/commands/restore-backup.handler";
import { StartDatabaseHandler } from "@/modules/databases/application/commands/start-database.handler";
import { StopDatabaseHandler } from "@/modules/databases/application/commands/stop-database.handler";
import { TriggerBackupHandler } from "@/modules/databases/application/commands/trigger-backup.handler";
import { UpdateBackupConfigHandler } from "@/modules/databases/application/commands/update-backup-config.handler";
import { RunBackupHandler } from "@/modules/databases/application/jobs/run-backup.handler";
import { DatabaseProvisioner } from "@/modules/databases/application/database-provisioner";
import { GetDatabaseStatsHandler } from "@/modules/databases/application/queries/get-database-stats.handler";
import { GetDatabaseHandler } from "@/modules/databases/application/queries/get-database.handler";
import { ListBackupsHandler } from "@/modules/databases/application/queries/list-backups.handler";
import { DrizzleDatabaseRepository } from "@/modules/databases/infrastructure/persistence/drizzle-database.repository";
import { aesPasswordVault as vault } from "@/modules/databases/infrastructure/runtime/aes-password-vault";
import { startWorker } from "@/modules/databases/infrastructure/runtime/backup.worker";
import { BullmqBackupScheduler } from "@/modules/databases/infrastructure/runtime/bullmq-backup-scheduler";
import { DockerDatabaseRuntime } from "@/modules/databases/infrastructure/runtime/docker-database-runtime";
import { dockerImageEngines as engines } from "@/modules/databases/infrastructure/runtime/docker-image-engines";
import { LocalBackupFiles } from "@/modules/databases/infrastructure/runtime/local-backup-files";
import { notifierBackupNews as news } from "@/modules/databases/infrastructure/runtime/notifier-backup-news";
import { createDatabasesRouter } from "@/modules/databases/infrastructure/trpc/databases.router";

import type { DatabaseAccess } from "@/modules/databases/domain/database-access";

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

export { restoreBackupSchedules } from "@/modules/databases/infrastructure/runtime/backup-queue";
