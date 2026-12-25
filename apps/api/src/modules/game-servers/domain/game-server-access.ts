import type { ProjectAccess } from "../../../shared/domain/project-access";
import type { ProjectRole } from "../../../shared/domain/project-role";

/** Port: what a user may do with a game server, by its project. */
export interface GameServerAccess extends ProjectAccess {
  /**
   * Null without access or without such a server. A global admin is always
   * admin, even of a server that does not exist.
   */
  roleOn(user: { id: string; role: string }, serverId: string): Promise<ProjectRole | null>;
}
