import type { Actor } from "@/shared/application/actor";
import type { AuditLog } from "@/shared/application/audit.port";
import type { GameServer } from "@/modules/game-servers/domain/game-server.entity";

export type GameServerAction = `game_server.${
  | "create"
  | "update"
  | "start"
  | "stop"
  | "restart"
  | "delete"
  | "console_command"
  | "file_write"
  | "file_upload"
  | "file_mkdir"
  | "file_delete"
  | "file_rename"
  | "image_update"
  | "world_regenerate"
  | "backup"
  | "restore"
  | "delete_backup"
  | "update_backup_config"
  | "mod_add"
  | "mod_update"
  | "mod_remove"
  | "modpack_set"
  | "mods_apply"}`;

/** Never put a setting's value in `metadata`: it may be a secret. */
export class GameServerAudit {
  constructor(private readonly log: AuditLog<GameServerAction, "game_server">) {}

  record(
    actor: Actor,
    server: GameServer,
    action: GameServerAction,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    return this.log.record(actor, {
      action,
      resourceType: "game_server",
      resourceId: server.id,
      resourceName: server.name,
      ...(metadata ? { metadata } : {}),
    });
  }
}
