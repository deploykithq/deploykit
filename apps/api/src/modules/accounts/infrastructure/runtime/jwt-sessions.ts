import jwt from "jsonwebtoken";

import { refreshTokenStore } from "../../../../lib/redis";
import { DomainError } from "../../../../shared/domain/errors";

import type { Sessions } from "../../domain/sessions";

const refused = (message: string) => new DomainError("UNAUTHORIZED", message);

/** The user is all a token names: a role in it would outlive its change. */
const sign = (userId: string, secret: string, expiresIn: "15m" | "7d"): string =>
  jwt.sign({ userId }, secret, { expiresIn, algorithm: "HS256" });

const readUserId = (refreshToken: string): string => {
  try {
    const payload = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET!, {
      algorithms: ["HS256"],
    });
    return (payload as { userId: string }).userId;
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
    const accessToken = sign(userId, process.env.JWT_SECRET!, "15m");
    const refreshToken = sign(userId, process.env.JWT_REFRESH_SECRET!, "7d");
    await refreshTokenStore.set(refreshToken, userId);
    return { accessToken, refreshToken };
  },

  async userOf(refreshToken) {
    const userId = readUserId(refreshToken);
    if ((await refreshTokenStore.get(refreshToken)) !== userId) {
      throw refused("Refresh token revoked or not found");
    }
    return userId;
  },

  close: (refreshToken) => refreshTokenStore.del(refreshToken),
};
