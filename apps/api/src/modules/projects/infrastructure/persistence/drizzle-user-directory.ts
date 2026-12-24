import { eq } from "drizzle-orm";

import { users } from "../../../../db/schema/index";

import type { DB } from "../../../../db/index";
import type { DirectoryUser, UserDirectory } from "../../domain/user-directory";

/** Never the password hash. */
const columns = { id: true, email: true, role: true } as const;

export class DrizzleUserDirectory implements UserDirectory {
  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<DirectoryUser | null> {
    return (await this.db.query.users.findFirst({ where: eq(users.id, id), columns })) ?? null;
  }

  list(): Promise<DirectoryUser[]> {
    return this.db.query.users.findMany({ columns, orderBy: (u, { asc }) => [asc(u.email)] });
  }
}
