import type { ServerRepository } from "@/modules/servers/domain/server.repository";
import type { ServerAudit } from "@/modules/servers/application/server-audit";
import type { DeleteServerCommand } from "./delete-server.command";

/** Deleting one that is already gone is not an error. */
export class DeleteServerHandler {
  constructor(
    private readonly servers: ServerRepository,
    private readonly audit: ServerAudit,
  ) {}

  async execute({ actor, serverId }: DeleteServerCommand): Promise<void> {
    const server = await this.servers.findById(serverId);
    server?.assertCanDelete(await this.servers.countDeployed(serverId));
    await this.servers.delete(serverId);
    await this.audit.record(actor, {
      action: "server.delete",
      resourceType: "server",
      resourceId: serverId,
      resourceName: server?.name,
    });
  }
}
