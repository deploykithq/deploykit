import { findServer } from "@/modules/servers/application/find";

import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerHost } from "@/modules/servers/domain/server-host";

export interface ConnectionReport {
  success: boolean;
  error?: string;
  message?: string;
}

export class TestConnectionHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly host: ServerHost,
  ) {}

  async execute(serverId: string): Promise<ConnectionReport> {
    const server = await findServer(this.servers, serverId);
    if (server.isLocal) return { success: true, message: "Local server" };
    return this.host.testConnection(server);
  }
}
