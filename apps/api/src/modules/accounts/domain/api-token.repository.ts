import type { ApiToken } from "./api-token";

/** Port: where API tokens are kept. Each user only reaches their own. */
export interface ApiTokenRepository {
  /** Newest first. */
  listOf(userId: string): Promise<ApiToken[]>;
  countOf(userId: string): Promise<number>;
  add(token: ApiToken): Promise<void>;
  /** Returns the token it deleted, or null if the user has no such token. */
  delete(userId: string, tokenId: string): Promise<ApiToken | null>;
}
