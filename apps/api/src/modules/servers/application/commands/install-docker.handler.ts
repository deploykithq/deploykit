import { findServer } from "../find";

import type { ServerRepository } from "../../domain/server.repository";
import type { DockerInstallation, ServerHost } from "../../domain/server-host";

export class InstallDockerHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly host: ServerHost,
  ) {}

  async execute(serverId: string): Promise<DockerInstallation> {
    const server = await findServer(this.servers, serverId);
    server.assertCanInstallDocker();
    const result = await this.host.installDocker(server);
    if (result.success) {
      server.recordDockerInstalled(result.version);
      await this.servers.save(server);
    }
    return result;
  }
}
