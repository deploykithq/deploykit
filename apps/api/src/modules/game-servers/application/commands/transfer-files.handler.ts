import { DomainError } from "@/shared/domain/errors";
import { mayChangeCode } from "@/modules/game-servers/application/game-server-finder";

import type { Actor } from "@/shared/application/actor";
import type {
  FileDownload,
  FileTransfers,
  FileUpload,
} from "@/modules/game-servers/domain/file-transfers";
import type { GameBackupRepository } from "@/modules/game-servers/domain/game-backup.repository";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";

/** Files that go through HTTP as they are, unlike those the file manager edits. */
export class TransferFilesHandler<TStream> {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly backups: GameBackupRepository,
    private readonly transfers: FileTransfers<TStream>,
    private readonly audit: GameServerAudit,
  ) {}

  /** A plugin is code the server will run, so it takes the global role as well. */
  async upload(actor: Actor, serverId: string, file: FileUpload, content: TStream): Promise<void> {
    const { server, role } = await this.finder.find(actor, serverId, "operate");
    if (!mayChangeCode(actor, role)) {
      throw new DomainError("FORBIDDEN", "Operator access required");
    }
    await this.transfers.upload(server, file, content);
    const { volume, directory, name, size } = file;
    await this.audit.record(actor, server, "game_server.file_upload", {
      volume,
      path: directory ? `${directory}/${name}` : name,
      size,
    });
  }

  /** Config files and worlds hold passwords. */
  async download(
    actor: Actor,
    serverId: string,
    volume: string,
    path: string,
  ): Promise<FileDownload<TStream>> {
    const { server } = await this.finder.find(actor, serverId, "secrets");
    return this.transfers.download(server, volume, path);
  }

  async downloadBackup(
    actor: Actor,
    serverId: string,
    backupId: string | null,
  ): Promise<FileDownload<TStream>> {
    const { server } = await this.finder.find(actor, serverId, "secrets");
    const backup = backupId ? await this.backups.find(server.id, backupId) : null;
    if (backup?.status !== "success") throw new DomainError("NOT_FOUND", "Backup not found");
    const download = await this.transfers.openBackup(server, backup);
    if (!download) throw new DomainError("NOT_FOUND", "Backup file is missing");
    return download;
  }
}
