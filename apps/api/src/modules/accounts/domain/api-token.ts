import { DomainError } from "../../../shared/domain/errors";

export type TokenScope = "read" | "write";

/** A credential for programs. It acts as its user, and a `read` one only reads. */
export interface ApiToken {
  id: string;
  userId: string;
  name: string;
  tokenHash: string;
  /** How it starts, for its owner to tell it apart. */
  tokenPrefix: string;
  scope: string;
  /** Null is never. */
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export type PublicApiToken = Omit<ApiToken, "tokenHash" | "userId">;

/** A new token. `value` is only known now: what is kept is its hash. */
export interface TokenSecret {
  value: string;
  hash: string;
  prefix: string;
}

const MAX_PER_USER = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

export const assertRoomForToken = (current: number): void => {
  if (current >= MAX_PER_USER) {
    throw new DomainError(
      "BAD_REQUEST",
      `You can have at most ${MAX_PER_USER} API tokens. Revoke one first.`,
    );
  }
};

export const createApiToken = (
  userId: string,
  secret: TokenSecret,
  input: { name: string; scope: TokenScope; expiresInDays: number | null },
): ApiToken => {
  const now = new Date();
  const { name, scope, expiresInDays } = input;
  return {
    id: crypto.randomUUID(),
    userId,
    name,
    tokenHash: secret.hash,
    tokenPrefix: secret.prefix,
    scope,
    expiresAt: expiresInDays === null ? null : new Date(now.getTime() + expiresInDays * DAY_MS),
    lastUsedAt: null,
    createdAt: now,
  };
};

export const toPublicToken = ({
  tokenHash: _hash,
  userId: _userId,
  ...rest
}: ApiToken): PublicApiToken => rest;
