import { Server } from "@/modules/servers/domain/server.entity";

import type { ServerState } from "@/modules/servers/domain/server.entity";
import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerAudit } from "@/modules/servers/application/server-audit";
import type { CreateServerCommand } from "./create-server.command";

export class CreateServerHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly audit: ServerAudit,
  ) {}

  async execute({ actor, input }: CreateServerCommand): Promise<ServerState> {
    const server = Server.remote(input);
    await this.servers.save(server);
    await this.audit.record(actor, {
      action: "server.create",
      resourceType: "server",
      resourceId: server.id,
      resourceName: server.name,
      metadata: { host: input.host, username: input.username },
    });
    return server.toState();
  }
}
