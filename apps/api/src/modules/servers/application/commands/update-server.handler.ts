import { findServer } from "@/modules/servers/application/find";

import type { ServerState } from "@/modules/servers/domain/server.entity";
import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerAudit } from "@/modules/servers/application/server-audit";
import type { UpdateServerCommand } from "./update-server.command";

export class UpdateServerHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly audit: ServerAudit,
  ) {}

  async execute({ actor, serverId, changes }: UpdateServerCommand): Promise<ServerState> {
    const server = await findServer(this.servers, serverId);
    server.configure(changes);
    await this.servers.save(server);
    await this.audit.record(actor, {
      action: "server.update",
      resourceType: "server",
      resourceId: server.id,
      resourceName: server.name,
      metadata: { ...changes },
    });
    return server.toState();
  }
}
