import { isGlobalAdmin } from "../../../../shared/domain/project-role";

import type { Actor } from "../../../../shared/application/actor";
import type { ProjectAccess } from "../../../../shared/domain/project-access";
import type { ServerReadModel } from "./server.read-model";

/** Anyone may see the servers, but of what runs on them only their own projects'. */
export class ListServersHandler<TSummary> {
  constructor(
    private readonly access: ProjectAccess,
    private readonly views: ServerReadModel<TSummary, unknown, unknown>,
  ) {}

  async execute(actor: Actor): Promise<TSummary[]> {
    return isGlobalAdmin(actor.user)
      ? this.views.list()
      : this.views.list(await this.access.memberProjectIds(actor.user));
  }
}
