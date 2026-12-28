import { findVisible } from "@/modules/databases/application/find-database";

import type { ContainerStats } from "@/shared/domain/container-stats";
import type { DatabaseAccess } from "@/modules/databases/domain/database-access";
import type { DatabaseRuntime } from "@/modules/databases/domain/database-runtime";
import type { DatabaseRepository } from "@/modules/databases/domain/database.repository";
import type { GetDatabaseStatsQuery } from "./get-database-stats.query";

export class GetDatabaseStatsHandler {
  constructor(
    private readonly access: DatabaseAccess,
    private readonly databases: DatabaseRepository,
    private readonly runtime: DatabaseRuntime,
  ) {}

  async execute({ actor, databaseId }: GetDatabaseStatsQuery): Promise<ContainerStats | null> {
    const database = await findVisible(this.access, this.databases, actor, databaseId);
    const { serverId, containerId } = database;
    if (!containerId) return null;
    return this.runtime.stats(serverId, containerId).catch(() => null);
  }
}
