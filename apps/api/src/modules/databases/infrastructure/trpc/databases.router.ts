import { createDatabaseSchema } from "@deploykit/shared";

import { protectedProcedure, router } from "@/trpc";
import { CreateDatabaseCommand } from "@/modules/databases/application/commands/create-database.command";
import { DeleteBackupCommand } from "@/modules/databases/application/commands/delete-backup.command";
import { DeleteDatabaseCommand } from "@/modules/databases/application/commands/delete-database.command";
import { RestoreBackupCommand } from "@/modules/databases/application/commands/restore-backup.command";
import { StartDatabaseCommand } from "@/modules/databases/application/commands/start-database.command";
import { StopDatabaseCommand } from "@/modules/databases/application/commands/stop-database.command";
import { TriggerBackupCommand } from "@/modules/databases/application/commands/trigger-backup.command";
import { UpdateBackupConfigCommand } from "@/modules/databases/application/commands/update-backup-config.command";
import { GetDatabaseStatsQuery } from "@/modules/databases/application/queries/get-database-stats.query";
import { GetDatabaseQuery } from "@/modules/databases/application/queries/get-database.query";
import { ListBackupsQuery } from "@/modules/databases/application/queries/list-backups.query";
import { backupFileDto } from "@/modules/databases/infrastructure/trpc/dto/backup-file.dto";
import { byIdDto } from "@/modules/databases/infrastructure/trpc/dto/database-id.dto";
import { updateBackupConfigDto } from "@/modules/databases/infrastructure/trpc/dto/update-backup-config.dto";

import type { CreateDatabaseHandler } from "@/modules/databases/application/commands/create-database.handler";
import type { DeleteBackupHandler } from "@/modules/databases/application/commands/delete-backup.handler";
import type { DeleteDatabaseHandler } from "@/modules/databases/application/commands/delete-database.handler";
import type { RestoreBackupHandler } from "@/modules/databases/application/commands/restore-backup.handler";
import type { StartDatabaseHandler } from "@/modules/databases/application/commands/start-database.handler";
import type { StopDatabaseHandler } from "@/modules/databases/application/commands/stop-database.handler";
import type { TriggerBackupHandler } from "@/modules/databases/application/commands/trigger-backup.handler";
import type { UpdateBackupConfigHandler } from "@/modules/databases/application/commands/update-backup-config.handler";
import type { GetDatabaseStatsHandler } from "@/modules/databases/application/queries/get-database-stats.handler";
import type { GetDatabaseHandler } from "@/modules/databases/application/queries/get-database.handler";
import type { ListBackupsHandler } from "@/modules/databases/application/queries/list-backups.handler";

interface DatabaseHandlersI {
  get: GetDatabaseHandler;
  create: CreateDatabaseHandler;
  delete: DeleteDatabaseHandler;
  start: StartDatabaseHandler;
  stop: StopDatabaseHandler;
  stats: GetDatabaseStatsHandler;
  updateBackupConfig: UpdateBackupConfigHandler;
  triggerBackup: TriggerBackupHandler;
  listBackups: ListBackupsHandler;
  deleteBackup: DeleteBackupHandler;
  restoreBackup: RestoreBackupHandler;
}

/**
 * Every procedure is a `protectedProcedure`: the global role does not matter
 * here, and each handler checks the caller's role in the project.
 */
export const createDatabasesRouter = (handlers: DatabaseHandlersI) =>
  router({
    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.get.execute(new GetDatabaseQuery(ctx, input.id))),

    create: protectedProcedure
      .input(createDatabaseSchema)
      .mutation(({ ctx, input }) => handlers.create.execute(new CreateDatabaseCommand(ctx, input))),

    delete: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteDatabaseCommand(ctx, input.id));
      return { success: true };
    }),

    start: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      const { provisioned } = await handlers.start.execute(new StartDatabaseCommand(ctx, input.id));
      return { success: true, provisioned };
    }),

    stop: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.stop.execute(new StopDatabaseCommand(ctx, input.id));
      return { success: true };
    }),

    stats: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.stats.execute(new GetDatabaseStatsQuery(ctx, input.id))),

    updateBackupConfig: protectedProcedure
      .input(updateBackupConfigDto)
      .mutation(({ ctx, input: { id, ...config } }) =>
        handlers.updateBackupConfig.execute(new UpdateBackupConfigCommand(ctx, id, config)),
      ),

    triggerBackup: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.triggerBackup.execute(new TriggerBackupCommand(ctx, input.id));
      return { success: true };
    }),

    listBackups: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.listBackups.execute(new ListBackupsQuery(ctx, input.id))),

    deleteBackup: protectedProcedure.input(backupFileDto).mutation(async ({ ctx, input }) => {
      await handlers.deleteBackup.execute(new DeleteBackupCommand(ctx, input.id, input.filename));
      return { success: true };
    }),

    restoreBackup: protectedProcedure.input(backupFileDto).mutation(async ({ ctx, input }) => {
      await handlers.restoreBackup.execute(new RestoreBackupCommand(ctx, input.id, input.filename));
      return { success: true };
    }),
  });
