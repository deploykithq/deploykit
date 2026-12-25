import { DomainError } from "../../../../shared/domain/errors";

import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { GameServerDetail, GameServerReadModel } from "./game-server.read-model";
import type { ListGameServersQuery } from "./list-game-servers.query";

export class ListGameServersHandler<TSummary> {
  constructor(
    private readonly access: ProjectAccess,
    private readonly views: GameServerReadModel<TSummary, GameServerDetail>,
  ) {}

  async execute({ actor, projectId }: ListGameServersQuery): Promise<TSummary[]> {
    if (!(await this.access.roleIn(actor.user, projectId))) {
      throw new DomainError("NOT_FOUND", "Project not found");
    }
    return this.views.listByProject(projectId);
  }
}
