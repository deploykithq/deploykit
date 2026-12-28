import { and, desc, eq } from "drizzle-orm";

import { apiTokens } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { ApiToken } from "@/modules/accounts/domain/api-token";
import type { ApiTokenRepository } from "@/modules/accounts/domain/api-token.repository";

export class DrizzleApiTokenRepository implements ApiTokenRepository {
  constructor(private readonly db: DB) {}

  listOf(userId: string): Promise<ApiToken[]> {
    return this.db.query.apiTokens.findMany({
      where: eq(apiTokens.userId, userId),
      orderBy: [desc(apiTokens.createdAt)],
    });
  }

  countOf(userId: string): Promise<number> {
    return this.db.$count(apiTokens, eq(apiTokens.userId, userId));
  }

  async add(token: ApiToken): Promise<void> {
    await this.db.insert(apiTokens).values(token);
  }

  async delete(userId: string, tokenId: string): Promise<ApiToken | null> {
    const [deleted] = await this.db
      .delete(apiTokens)
      .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId)))
      .returning();
    return deleted ?? null;
  }
}
