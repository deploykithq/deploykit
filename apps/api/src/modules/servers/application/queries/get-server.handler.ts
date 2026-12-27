import { serverNotFound } from "@/modules/servers/application/find";

import type { ServerReadModel } from "./server.read-model";

export class GetServerHandler<TDetail> {
  constructor(private readonly views: ServerReadModel<unknown, TDetail, unknown>) {}

  async execute(serverId: string): Promise<TDetail> {
    const server = await this.views.find(serverId);
    if (!server) throw serverNotFound();
    return server;
  }
}
