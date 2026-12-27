import { eq } from "drizzle-orm";

import { applications, composeServices, databases, gameServers } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { RunningService, RunningServices } from "../../domain/running-service";

const columns = { id: true, name: true, containerId: true } as const;

export class DrizzleRunningServices implements RunningServices {
  constructor(private readonly db: DB) {}

  async list(): Promise<RunningService[]> {
    const { query } = this.db;
    const [apps, dbs, stacks, games] = await Promise.all([
      query.applications.findMany({ where: eq(applications.status, "running"), columns }),
      query.databases.findMany({ where: eq(databases.status, "running"), columns }),
      query.composeServices.findMany({
        where: eq(composeServices.status, "running"),
        columns: { id: true, name: true },
      }),
      query.gameServers.findMany({ where: eq(gameServers.status, "running"), columns }),
    ]);
    return [
      ...apps.map((app) => ({ ...app, type: "application" as const })),
      ...dbs.map((database) => ({ ...database, type: "database" as const })),
      ...stacks.map((stack) => ({ ...stack, type: "compose" as const, containerId: null })),
      ...games.map((game) => ({ ...game, type: "game_server" as const })),
    ];
  }
}
