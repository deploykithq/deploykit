import { findServer } from "../find";

import type { ServerHealth } from "../../domain/server.entity";
import type { ServerRepository } from "../../domain/server.repository";
import type { ServerHost } from "../../domain/server-host";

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
