import { Server } from "@/modules/servers/domain/server.entity";

import type { ServerState } from "@/modules/servers/domain/server.entity";
import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerAudit } from "@/modules/servers/application/server-audit";
import type { CreateLocalServerCommand } from "./create-local-server.command";

/** There is one at most, so asking again gives the same one. */
export class CreateLocalServerHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly audit: ServerAudit,
  ) {}

  async execute({ actor }: CreateLocalServerCommand): Promise<ServerState> {
    const existing = await this.servers.findLocal();
    if (existing) return existing.toState();

    const server = Server.local();
    await this.servers.save(server);
    await this.audit.record(actor, {
      action: "server.create",
      resourceType: "server",
      resourceId: server.id,
      resourceName: server.name,
      metadata: { isLocal: true },
    });
    return server.toState();
  }
}
