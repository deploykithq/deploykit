import { findServer } from "@/modules/servers/application/find";

import type { ServerHealth } from "@/modules/servers/domain/server.entity";
import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerHost } from "@/modules/servers/domain/server-host";

export class CheckServerHealthHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly host: ServerHost,
  ) {}

  async execute(serverId: string): Promise<ServerHealth> {
    const server = await findServer(this.servers, serverId);
    const health = await this.host.inspect(server);
    server.recordHealth(health);
    await this.servers.save(server);
    return health;
  }
}
