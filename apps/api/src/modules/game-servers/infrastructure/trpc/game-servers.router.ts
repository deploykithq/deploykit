import {
  createGameServerSchema,
  gameBackupConfigSchema,
  gameConsoleCommandSchema,
  regenerateWorldSchema,
  updateGameServerSchema,
} from "@deploykit/shared";

import { adminProcedure, operatorProcedure, protectedProcedure, router } from "@/trpc";
import { CreateBackupCommand } from "@/modules/game-servers/application/commands/create-backup.command";
import { CreateGameServerCommand } from "@/modules/game-servers/application/commands/create-game-server.command";
import { DeleteBackupCommand } from "@/modules/game-servers/application/commands/delete-backup.command";
import { DeleteGameServerCommand } from "@/modules/game-servers/application/commands/delete-game-server.command";
import { DeletePathCommand } from "@/modules/game-servers/application/commands/delete-path.command";
import { MakeDirectoryCommand } from "@/modules/game-servers/application/commands/make-directory.command";
import { PlanBackupsCommand } from "@/modules/game-servers/application/commands/plan-backups.command";
import { RegenerateWorldCommand } from "@/modules/game-servers/application/commands/regenerate-world.command";
import { RenamePathCommand } from "@/modules/game-servers/application/commands/rename-path.command";
import { RestartGameServerCommand } from "@/modules/game-servers/application/commands/restart-game-server.command";
import { RestoreBackupCommand } from "@/modules/game-servers/application/commands/restore-backup.command";
import { SendConsoleCommandCommand } from "@/modules/game-servers/application/commands/send-console-command.command";
import { StartGameServerCommand } from "@/modules/game-servers/application/commands/start-game-server.command";
import { StopGameServerCommand } from "@/modules/game-servers/application/commands/stop-game-server.command";
import { UpdateGameServerCommand } from "@/modules/game-servers/application/commands/update-game-server.command";
import { UpdateImageCommand } from "@/modules/game-servers/application/commands/update-image.command";
import { WriteFileCommand } from "@/modules/game-servers/application/commands/write-file.command";
import { findGame } from "@/modules/game-servers/application/find-game";
import { CheckImageQuery } from "@/modules/game-servers/application/queries/check-image.query";
import { GetGameServerQuery } from "@/modules/game-servers/application/queries/get-game-server.query";
import { GetGameServerStatsQuery } from "@/modules/game-servers/application/queries/get-game-server-stats.query";
import { GetWorldQuery } from "@/modules/game-servers/application/queries/get-world.query";
import { ListBackupsQuery } from "@/modules/game-servers/application/queries/list-backups.query";
import { ListFilesQuery } from "@/modules/game-servers/application/queries/list-files.query";
import { ListGameServersQuery } from "@/modules/game-servers/application/queries/list-game-servers.query";
import { ReadFileQuery } from "@/modules/game-servers/application/queries/read-file.query";
import {
  deleteBackupDto,
  restoreBackupDto,
} from "@/modules/game-servers/infrastructure/trpc/dto/backups.dto";
import { deleteGameServerDto } from "@/modules/game-servers/infrastructure/trpc/dto/delete-game-server.dto";
import {
  makeDirectoryDto,
  pathDto,
  renamePathDto,
  writeFileDto,
} from "@/modules/game-servers/infrastructure/trpc/dto/files.dto";
import { gameDto } from "@/modules/game-servers/infrastructure/trpc/dto/game-id.dto";
import { byIdDto } from "@/modules/game-servers/infrastructure/trpc/dto/game-server-id.dto";
import { listGameServersDto } from "@/modules/game-servers/infrastructure/trpc/dto/list-game-servers.dto";
import { updateImageDto } from "@/modules/game-servers/infrastructure/trpc/dto/update-image.dto";
import { createModsRouter } from "./mods.router";

import type { CreateBackupHandler } from "@/modules/game-servers/application/commands/create-backup.handler";
import type { CreateGameServerHandler } from "@/modules/game-servers/application/commands/create-game-server.handler";
import type { DeleteBackupHandler } from "@/modules/game-servers/application/commands/delete-backup.handler";
import type { DeleteGameServerHandler } from "@/modules/game-servers/application/commands/delete-game-server.handler";
import type { DeletePathHandler } from "@/modules/game-servers/application/commands/delete-path.handler";
import type { MakeDirectoryHandler } from "@/modules/game-servers/application/commands/make-directory.handler";
import type { PlanBackupsHandler } from "@/modules/game-servers/application/commands/plan-backups.handler";
import type { RegenerateWorldHandler } from "@/modules/game-servers/application/commands/regenerate-world.handler";
import type { RenamePathHandler } from "@/modules/game-servers/application/commands/rename-path.handler";
import type { RestartGameServerHandler } from "@/modules/game-servers/application/commands/restart-game-server.handler";
import type { RestoreBackupHandler } from "@/modules/game-servers/application/commands/restore-backup.handler";
import type { SendConsoleCommandHandler } from "@/modules/game-servers/application/commands/send-console-command.handler";
import type { StartGameServerHandler } from "@/modules/game-servers/application/commands/start-game-server.handler";
import type { StopGameServerHandler } from "@/modules/game-servers/application/commands/stop-game-server.handler";
import type { UpdateGameServerHandler } from "@/modules/game-servers/application/commands/update-game-server.handler";
import type { UpdateImageHandler } from "@/modules/game-servers/application/commands/update-image.handler";
import type { WriteFileHandler } from "@/modules/game-servers/application/commands/write-file.handler";
import type { CheckImageHandler } from "@/modules/game-servers/application/queries/check-image.handler";
import type { GameServerDetail } from "@/modules/game-servers/application/queries/game-server.read-model";
import type { GetGameServerHandler } from "@/modules/game-servers/application/queries/get-game-server.handler";
import type { GetGameServerStatsHandler } from "@/modules/game-servers/application/queries/get-game-server-stats.handler";
import type { GetWorldHandler } from "@/modules/game-servers/application/queries/get-world.handler";
import type { ListBackupsHandler } from "@/modules/game-servers/application/queries/list-backups.handler";
import type { ListFilesHandler } from "@/modules/game-servers/application/queries/list-files.handler";
import type { ListGameServersHandler } from "@/modules/game-servers/application/queries/list-game-servers.handler";
import type { ReadFileHandler } from "@/modules/game-servers/application/queries/read-file.handler";
import type { Game } from "@/modules/game-servers/domain/game";
import type { GameCatalog } from "@/modules/game-servers/domain/game-catalog";
import type { ModHandlersI } from "./mods.router";

interface GameServerHandlersI<
  TList,
  TGame extends Game,
  TSummary,
  TDetail extends GameServerDetail,
  TWorld extends object,
> {
  /** Public data without rules of its own, so it is read directly. */
  games: GameCatalog<TList, TGame>;
  list: ListGameServersHandler<TSummary>;
  byId: GetGameServerHandler<TDetail>;
  stats: GetGameServerStatsHandler;
  create: CreateGameServerHandler;
  update: UpdateGameServerHandler;
  start: StartGameServerHandler;
  stop: StopGameServerHandler;
  restart: RestartGameServerHandler;
  delete: DeleteGameServerHandler;
  consoleSend: SendConsoleCommandHandler;
  listFiles: ListFilesHandler;
  readFile: ReadFileHandler;
  writeFile: WriteFileHandler;
  makeDirectory: MakeDirectoryHandler;
  deletePath: DeletePathHandler;
  renamePath: RenamePathHandler;
  checkImage: CheckImageHandler;
  updateImage: UpdateImageHandler;
  world: GetWorldHandler<TWorld>;
  regenerateWorld: RegenerateWorldHandler;
  listBackups: ListBackupsHandler;
  createBackup: CreateBackupHandler;
  restoreBackup: RestoreBackupHandler;
  deleteBackup: DeleteBackupHandler;
  planBackups: PlanBackupsHandler;
  mods: ModHandlersI;
}

/**
 * Each handler checks the caller's role in the project. What changes the code
 * a server runs, or what it is told, also takes the global operator role:
 * those are the `operatorProcedure`s.
 */
export const createGameServersRouter = <
  TList,
  TGame extends Game,
  TSummary,
  TDetail extends GameServerDetail,
  TWorld extends object,
>(
  handlers: GameServerHandlersI<TList, TGame, TSummary, TDetail, TWorld>,
) =>
  router({
    mods: createModsRouter(handlers.mods),

    catalog: router({
      list: protectedProcedure.query(() => handlers.games.list()),

      byId: protectedProcedure
        .input(gameDto)
        .query(({ input }) => findGame(handlers.games, input.id)),

      refresh: adminProcedure.mutation(() => handlers.games.refresh()),
    }),

    listByProject: protectedProcedure
      .input(listGameServersDto)
      .query(({ ctx, input }) =>
        handlers.list.execute(new ListGameServersQuery(ctx, input.projectId)),
      ),

    byId: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.byId.execute(new GetGameServerQuery(ctx, input.id))),

    create: protectedProcedure
      .input(createGameServerSchema)
      .mutation(({ ctx, input }) =>
        handlers.create.execute(new CreateGameServerCommand(ctx, input)),
      ),

    update: protectedProcedure
      .input(updateGameServerSchema)
      .mutation(({ ctx, input: { id, ...changes } }) =>
        handlers.update.execute(new UpdateGameServerCommand(ctx, id, changes)),
      ),

    start: protectedProcedure
      .input(byIdDto)
      .mutation(({ ctx, input }) =>
        handlers.start.execute(new StartGameServerCommand(ctx, input.id)),
      ),

    stop: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.stop.execute(new StopGameServerCommand(ctx, input.id));
      return { success: true };
    }),

    restart: protectedProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.restart.execute(new RestartGameServerCommand(ctx, input.id));
      return { success: true };
    }),

    delete: protectedProcedure.input(deleteGameServerDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteGameServerCommand(ctx, input.id, input.deleteData));
      return { success: true };
    }),

    stats: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.stats.execute(new GetGameServerStatsQuery(ctx, input.id)),
      ),

    consoleSend: operatorProcedure
      .input(gameConsoleCommandSchema)
      .mutation(async ({ ctx, input }) => ({
        output: await handlers.consoleSend.execute(
          new SendConsoleCommandCommand(ctx, input.id, input.command),
        ),
      })),

    files: router({
      list: protectedProcedure
        .input(pathDto)
        .query(({ ctx, input }) =>
          handlers.listFiles.execute(new ListFilesQuery(ctx, input.id, input.volume, input.path)),
        ),

      read: protectedProcedure
        .input(pathDto)
        .query(({ ctx, input }) =>
          handlers.readFile.execute(new ReadFileQuery(ctx, input.id, input.volume, input.path)),
        ),

      write: operatorProcedure
        .input(writeFileDto)
        .mutation(({ ctx, input }) =>
          handlers.writeFile.execute(
            new WriteFileCommand(ctx, input.id, input.volume, input.path, input.content),
          ),
        ),

      mkdir: operatorProcedure.input(makeDirectoryDto).mutation(async ({ ctx, input }) => {
        await handlers.makeDirectory.execute(
          new MakeDirectoryCommand(ctx, input.id, input.volume, input.path, input.name),
        );
        return { success: true };
      }),

      delete: operatorProcedure.input(pathDto).mutation(async ({ ctx, input }) => {
        await handlers.deletePath.execute(
          new DeletePathCommand(ctx, input.id, input.volume, input.path),
        );
        return { success: true };
      }),

      rename: operatorProcedure.input(renamePathDto).mutation(async ({ ctx, input }) => {
        await handlers.renamePath.execute(
          new RenamePathCommand(ctx, input.id, input.volume, input.path, input.to),
        );
        return { success: true };
      }),
    }),

    image: router({
      check: protectedProcedure
        .input(byIdDto)
        .query(({ ctx, input }) => handlers.checkImage.execute(new CheckImageQuery(ctx, input.id))),

      update: operatorProcedure
        .input(updateImageDto)
        .mutation(({ ctx, input }) =>
          handlers.updateImage.execute(new UpdateImageCommand(ctx, input.id, input.safetyBackup)),
        ),
    }),

    world: router({
      info: protectedProcedure
        .input(byIdDto)
        .query(({ ctx, input }) => handlers.world.execute(new GetWorldQuery(ctx, input.id))),

      regenerate: operatorProcedure
        .input(regenerateWorldSchema)
        .mutation(({ ctx, input }) =>
          handlers.regenerateWorld.execute(new RegenerateWorldCommand(ctx, input.id, input.values)),
        ),
    }),

    backups: router({
      list: protectedProcedure
        .input(byIdDto)
        .query(({ ctx, input }) =>
          handlers.listBackups.execute(new ListBackupsQuery(ctx, input.id)),
        ),

      create: protectedProcedure
        .input(byIdDto)
        .mutation(({ ctx, input }) =>
          handlers.createBackup.execute(new CreateBackupCommand(ctx, input.id)),
        ),

      restore: protectedProcedure.input(restoreBackupDto).mutation(async ({ ctx, input }) => {
        await handlers.restoreBackup.execute(
          new RestoreBackupCommand(ctx, input.id, input.backupId, input.safetyBackup),
        );
        return { success: true };
      }),

      delete: protectedProcedure.input(deleteBackupDto).mutation(async ({ ctx, input }) => {
        await handlers.deleteBackup.execute(new DeleteBackupCommand(ctx, input.id, input.backupId));
        return { success: true };
      }),

      updateConfig: protectedProcedure
        .input(gameBackupConfigSchema)
        .mutation(async ({ ctx, input }) => {
          await handlers.planBackups.execute(
            new PlanBackupsCommand(ctx, input.id, {
              enabled: input.backupEnabled,
              cron: input.backupCron,
              retention: input.backupRetention,
            }),
          );
          return { success: true };
        }),
    }),
  });
