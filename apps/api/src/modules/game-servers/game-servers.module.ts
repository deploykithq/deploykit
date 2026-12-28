/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { getProjectRoleByGameServerId } from "@/modules/projects/projects.api";
import { aesSecretBox as secretBox } from "@/shared/infrastructure/security/aes-secret-box";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { BackupLauncher } from "@/modules/game-servers/application/backup-launcher";
import { TransferFilesHandler } from "@/modules/game-servers/application/commands/transfer-files.handler";
import { AddModHandler } from "@/modules/game-servers/application/commands/add-mod.handler";
import { ApplyModsHandler } from "@/modules/game-servers/application/commands/apply-mods.handler";
import { CreateBackupHandler } from "@/modules/game-servers/application/commands/create-backup.handler";
import { CreateGameServerHandler } from "@/modules/game-servers/application/commands/create-game-server.handler";
import { DeleteBackupHandler } from "@/modules/game-servers/application/commands/delete-backup.handler";
import { DeleteGameServerHandler } from "@/modules/game-servers/application/commands/delete-game-server.handler";
import { DeletePathHandler } from "@/modules/game-servers/application/commands/delete-path.handler";
import { MakeDirectoryHandler } from "@/modules/game-servers/application/commands/make-directory.handler";
import { PlanBackupsHandler } from "@/modules/game-servers/application/commands/plan-backups.handler";
import { RegenerateWorldHandler } from "@/modules/game-servers/application/commands/regenerate-world.handler";
import { RemoveModHandler } from "@/modules/game-servers/application/commands/remove-mod.handler";
import { RenamePathHandler } from "@/modules/game-servers/application/commands/rename-path.handler";
import { RestartGameServerHandler } from "@/modules/game-servers/application/commands/restart-game-server.handler";
import { RestoreBackupHandler } from "@/modules/game-servers/application/commands/restore-backup.handler";
import { SendConsoleCommandHandler } from "@/modules/game-servers/application/commands/send-console-command.handler";
import { SetModKeyHandler } from "@/modules/game-servers/application/commands/set-mod-key.handler";
import { SetModpackHandler } from "@/modules/game-servers/application/commands/set-modpack.handler";
import { StartGameServerHandler } from "@/modules/game-servers/application/commands/start-game-server.handler";
import { StopGameServerHandler } from "@/modules/game-servers/application/commands/stop-game-server.handler";
import { UpdateGameServerHandler } from "@/modules/game-servers/application/commands/update-game-server.handler";
import { UpdateImageHandler } from "@/modules/game-servers/application/commands/update-image.handler";
import { UpdateModHandler } from "@/modules/game-servers/application/commands/update-mod.handler";
import { WriteFileHandler } from "@/modules/game-servers/application/commands/write-file.handler";
import { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import { BackupRetention } from "@/modules/game-servers/application/jobs/backup-retention";
import { JobReporter } from "@/modules/game-servers/application/jobs/job-reporter";
import { ReleaseAbandonedHandler } from "@/modules/game-servers/application/jobs/release-abandoned.handler";
import { RunApplyModsHandler } from "@/modules/game-servers/application/jobs/run-apply-mods.handler";
import { RunBackupHandler } from "@/modules/game-servers/application/jobs/run-backup.handler";
import { RunRegenerateWorldHandler } from "@/modules/game-servers/application/jobs/run-regenerate-world.handler";
import { RunRestoreHandler } from "@/modules/game-servers/application/jobs/run-restore.handler";
import { RunUpdateImageHandler } from "@/modules/game-servers/application/jobs/run-update-image.handler";
import { CheckImageHandler } from "@/modules/game-servers/application/queries/check-image.handler";
import { CheckModUpdatesHandler } from "@/modules/game-servers/application/queries/check-mod-updates.handler";
import { GetGameServerHandler } from "@/modules/game-servers/application/queries/get-game-server.handler";
import { GetGameServerStatsHandler } from "@/modules/game-servers/application/queries/get-game-server-stats.handler";
import { GetWorldHandler } from "@/modules/game-servers/application/queries/get-world.handler";
import { ListBackupsHandler } from "@/modules/game-servers/application/queries/list-backups.handler";
import { ListFilesHandler } from "@/modules/game-servers/application/queries/list-files.handler";
import { ListGameServersHandler } from "@/modules/game-servers/application/queries/list-game-servers.handler";
import { ListModSourcesHandler } from "@/modules/game-servers/application/queries/list-mod-sources.handler";
import { ListModVersionsHandler } from "@/modules/game-servers/application/queries/list-mod-versions.handler";
import { ListModsHandler } from "@/modules/game-servers/application/queries/list-mods.handler";
import { ReadFileHandler } from "@/modules/game-servers/application/queries/read-file.handler";
import { SearchModpacksHandler } from "@/modules/game-servers/application/queries/search-modpacks.handler";
import { SearchModsHandler } from "@/modules/game-servers/application/queries/search-mods.handler";
import { createGameFileRoutes } from "@/modules/game-servers/infrastructure/http/game-files.routes";
import { DrizzleGameBackupRepository } from "@/modules/game-servers/infrastructure/persistence/drizzle-game-backup.repository";
import { DrizzleGameServerReadModel } from "@/modules/game-servers/infrastructure/persistence/drizzle-game-server.read-model";
import { DrizzleGameServerRepository } from "@/modules/game-servers/infrastructure/persistence/drizzle-game-server.repository";
import { DrizzleModRepository } from "@/modules/game-servers/infrastructure/persistence/drizzle-mod.repository";
import { bullmqGameServerJobs as jobs } from "@/modules/game-servers/infrastructure/runtime/bullmq-game-server-jobs";
import { DockerGameServerRuntime } from "@/modules/game-servers/infrastructure/runtime/docker-game-server-runtime";
import { dockerHostPorts as ports } from "@/modules/game-servers/infrastructure/runtime/docker-host-ports";
import { formGameSettings as settings } from "@/modules/game-servers/infrastructure/runtime/form-game-settings";
import { startWorker } from "@/modules/game-servers/infrastructure/runtime/game-backup.worker";
import { helperGameFiles as files } from "@/modules/game-servers/infrastructure/runtime/helper-game-files";
import { helperWorldArchives as archives } from "@/modules/game-servers/infrastructure/runtime/helper-world-archives";
import { instanceModKeys as modKeys } from "@/modules/game-servers/infrastructure/runtime/instance-mod-keys";
import { notifierBackupNews as news } from "@/modules/game-servers/infrastructure/runtime/notifier-backup-news";
import { registryGameCatalog as games } from "@/modules/game-servers/infrastructure/runtime/registry-game-catalog";
import {
  backupArchives,
  backupSchedule,
  gameConsole,
  gameImages,
  gameWorlds,
  hostAddress,
  redisRateLimiter as limiter,
} from "@/modules/game-servers/infrastructure/runtime/service-adapters";
import { siteModCatalog as modCatalog } from "@/modules/game-servers/infrastructure/runtime/site-mod-catalog";
import { streamedFileTransfers as transfers } from "@/modules/game-servers/infrastructure/runtime/streamed-file-transfers";
import { createGameServersRouter } from "@/modules/game-servers/infrastructure/trpc/game-servers.router";
import { createSettingsRouter } from "@/modules/game-servers/infrastructure/trpc/settings.router";

import type { GameServerAccess } from "@/modules/game-servers/domain/game-server-access";

const access: GameServerAccess = { ...projectAccess, roleOn: getProjectRoleByGameServerId };
const audit = new GameServerAudit(createAuditLog(db));
const servers = new DrizzleGameServerRepository(db);
const backups = new DrizzleGameBackupRepository(db);
const mods = new DrizzleModRepository(db);
const views = new DrizzleGameServerReadModel(db);
const runtime = new DockerGameServerRuntime();
const finder = new GameServerFinder(access, servers);
const launcher = new BackupLauncher(backups, jobs);

export const gameServerRouter = createGameServersRouter({
  games,
  list: new ListGameServersHandler(access, views),
  byId: new GetGameServerHandler(finder, views, secretBox, hostAddress),
  stats: new GetGameServerStatsHandler(finder, runtime),
  create: new CreateGameServerHandler(
    access,
    servers,
    games,
    settings,
    modCatalog,
    ports,
    secretBox,
    runtime,
    audit,
  ),
  update: new UpdateGameServerHandler(finder, servers, settings, ports, secretBox, runtime, audit),
  start: new StartGameServerHandler(finder, runtime, audit),
  stop: new StopGameServerHandler(finder, runtime, audit),
  restart: new RestartGameServerHandler(finder, runtime, audit),
  delete: new DeleteGameServerHandler(finder, servers, backupSchedule, runtime, audit),
  consoleSend: new SendConsoleCommandHandler(finder, limiter, gameConsole, audit),
  listFiles: new ListFilesHandler(finder, files),
  readFile: new ReadFileHandler(finder, files),
  writeFile: new WriteFileHandler(finder, files, audit),
  makeDirectory: new MakeDirectoryHandler(finder, files, audit),
  deletePath: new DeletePathHandler(finder, files, audit),
  renamePath: new RenamePathHandler(finder, files, audit),
  checkImage: new CheckImageHandler(finder, limiter, gameImages),
  updateImage: new UpdateImageHandler(finder, servers, gameImages, runtime, launcher, jobs, audit),
  world: new GetWorldHandler(finder, gameWorlds),
  regenerateWorld: new RegenerateWorldHandler(
    finder,
    servers,
    gameWorlds,
    runtime,
    launcher,
    jobs,
    audit,
  ),
  listBackups: new ListBackupsHandler(finder, backups),
  createBackup: new CreateBackupHandler(finder, launcher, audit),
  restoreBackup: new RestoreBackupHandler(finder, backups, runtime, launcher, jobs, audit),
  deleteBackup: new DeleteBackupHandler(finder, backups, backupArchives, audit),
  planBackups: new PlanBackupsHandler(finder, servers, backupSchedule, audit),
  mods: {
    sources: new ListModSourcesHandler(finder, games, modCatalog),
    search: new SearchModsHandler(finder, limiter, modCatalog),
    searchModpacks: new SearchModpacksHandler(limiter, games, modCatalog),
    versions: new ListModVersionsHandler(finder, limiter, games, modCatalog),
    list: new ListModsHandler(finder, mods, modCatalog, files),
    checkUpdates: new CheckModUpdatesHandler(finder, limiter, mods, modCatalog),
    add: new AddModHandler(finder, mods, modCatalog, audit),
    update: new UpdateModHandler(finder, mods, modCatalog, audit),
    remove: new RemoveModHandler(finder, mods, audit),
    setModpack: new SetModpackHandler(finder, servers, modCatalog, audit),
    apply: new ApplyModsHandler(finder, modCatalog, launcher, jobs, audit),
  },
});

/** The only settings of the instance so far are for mods. */
export const settingsRouter = createSettingsRouter(
  modKeys,
  new SetModKeyHandler(modKeys, createAuditLog(db)),
);

/** Uploads and downloads, outside tRPC. */
export const registerGameFileRoutes = createGameFileRoutes(
  new TransferFilesHandler(finder, backups, transfers, audit),
);

export const startGameBackupWorker = (): void => {
  const reporter = new JobReporter(runtime);
  const retention = new BackupRetention(servers, backups, backupArchives);
  startWorker({
    backup: new RunBackupHandler(servers, backups, runtime, gameConsole, archives, retention, news),
    restore: new RunRestoreHandler(servers, backups, runtime, archives, retention, reporter),
    applyMods: new RunApplyModsHandler(servers, backups, modCatalog, runtime, reporter),
    updateImage: new RunUpdateImageHandler(servers, backups, gameImages, runtime, reporter),
    regenerateWorld: new RunRegenerateWorldHandler(servers, backups, gameWorlds, runtime, reporter),
    releaseAbandoned: new ReleaseAbandonedHandler(servers, jobs, runtime),
  });
};

export { restoreGameBackupSchedules } from "@/modules/game-servers/infrastructure/runtime/game-backup-queue";
