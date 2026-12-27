import jwt from "jsonwebtoken";

import { refreshTokenStore } from "../../../../lib/redis";
import { DomainError } from "../../../../shared/domain/errors";

import type { Sessions } from "../../domain/sessions";

const refused = (message: string) => new DomainError("UNAUTHORIZED", message);

interface RefreshPayloadI {
  userId: string;
  /** In seconds, as JWTs have it. */
  iat: number;
  /** In milliseconds. Tokens made before it existed lack it. */
  issuedAt?: number;
}

const sign = (payload: object, secret: string, expiresIn: "15m" | "7d"): string =>
  jwt.sign(payload, secret, { expiresIn, algorithm: "HS256" });

const read = (refreshToken: string): RefreshPayloadI => {
  try {
    return jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!, {
      algorithms: ["HS256"],
    }) as RefreshPayloadI;
  } catch {
    throw refused("Invalid refresh token");
  }
};

/**
 * Pairs of JWTs. `createContext` in `trpc.ts` checks the access token by its
 * signature alone; the refresh token has to be in Redis too, where it can be
 * revoked.
 */
export const jwtSessions: Sessions = {
  async open(userId) {
    // The user is all an access token names: a role would outlive its change.
    const accessToken = sign({ userId }, process.env.JWT_SECRET!, "15m");
    const refresh = { userId, issuedAt: Date.now() };
    const refreshToken = sign(refresh, process.env.JWT_REFRESH_SECRET!, "7d");
    await refreshTokenStore.set(refreshToken, userId);
    return { accessToken, refreshToken };
  },

  async userOf(refreshToken) {
    const { userId, iat, issuedAt = iat * 1000 } = read(refreshToken);
    const [owner, closedAt] = await Promise.all([
      refreshTokenStore.get(refreshToken),
      refreshTokenStore.revokedAt(userId),
    ]);
    if (owner !== userId || issuedAt < closedAt) {
      throw refused("Refresh token revoked or not found");
    }
    return userId;
  },

  close: (refreshToken) => refreshTokenStore.del(refreshToken),
  closeAll: (userId) => refreshTokenStore.revokeAll(userId, Date.now()),
};
