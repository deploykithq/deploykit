import { desc, eq, inArray } from "drizzle-orm";

import { applications, databases, servers, sshKeys } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { ServerReadModel } from "../../application/queries/server.read-model";

const sshKey = { columns: { id: true, name: true, type: true, fingerprint: true } } as const;

const summariesFrom = (db: DB, projectIds?: string[]) =>
  db.query.servers.findMany({
    with: {
      sshKey,
      applications: {
        columns: { id: true, name: true, status: true, projectId: true },
        where: projectIds && inArray(applications.projectId, projectIds),
      },
      databases: {
        columns: { id: true, name: true, status: true, type: true, projectId: true },
        where: projectIds && inArray(databases.projectId, projectIds),
      },
    },
    orderBy: [desc(servers.createdAt)],
  });

const detailFrom = (db: DB, id: string) =>
  db.query.servers.findFirst({ where: eq(servers.id, id), with: { sshKey } });

/** The private half stays in the database. */
const keyView = {
  columns: { privateKey: false },
  with: { servers: { columns: { id: true, name: true } } },
} as const;

const keysFrom = (db: DB) =>
  db.query.sshKeys.findMany({ ...keyView, orderBy: [desc(sshKeys.createdAt)] });

type Summary = Awaited<ReturnType<typeof summariesFrom>>[number];
type Detail = NonNullable<Awaited<ReturnType<typeof detailFrom>>>;
type KeyView = Awaited<ReturnType<typeof keysFrom>>[number];

export class DrizzleServerReadModel implements ServerReadModel<Summary, Detail, KeyView> {
  constructor(private readonly db: DB) {}

  list(projectIds?: string[]): Promise<Summary[]> {
    return summariesFrom(this.db, projectIds);
  }

  async find(serverId: string): Promise<Detail | null> {
    return (await detailFrom(this.db, serverId)) ?? null;
  }

  listKeys(): Promise<KeyView[]> {
    return keysFrom(this.db);
  }

  async findKey(keyId: string): Promise<KeyView | null> {
    const key = await this.db.query.sshKeys.findFirst({ ...keyView, where: eq(sshKeys.id, keyId) });
    return key ?? null;
  }
}
