import { eq } from "drizzle-orm";

import { gameServers } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { GameServerReadModel } from "../../application/queries/game-server.read-model";

const summariesFrom = (db: DB, projectId: string) =>
  db.query.gameServers.findMany({
    where: eq(gameServers.projectId, projectId),
    columns: { secretConfig: false, spec: false, appliedModEnv: false },
    with: { ports: true },
  });

const detailFrom = (db: DB, id: string) =>
  db.query.gameServers.findFirst({
    where: eq(gameServers.id, id),
    columns: { appliedModEnv: false },
    with: { ports: true },
  });

type Summary = Awaited<ReturnType<typeof summariesFrom>>[number];
type Detail = NonNullable<Awaited<ReturnType<typeof detailFrom>>>;

export class DrizzleGameServerReadModel implements GameServerReadModel<Summary, Detail> {
  constructor(private readonly db: DB) {}

  listByProject(projectId: string): Promise<Summary[]> {
    return summariesFrom(this.db, projectId);
  }

  async find(serverId: string): Promise<Detail | null> {
    return (await detailFrom(this.db, serverId)) ?? null;
  }
}
