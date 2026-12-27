import { eq } from "drizzle-orm";
import jwt from "jsonwebtoken";

import { db } from "../../../../db/index";
import { users } from "../../../../db/schema/index";

import type { UserT } from "../../../../db/schema/index";

const userIdIn = (token: string): string | null => {
  try {
    const { userId } = jwt.verify(token, process.env.JWT_SECRET!, {
      algorithms: ["HS256"],
    }) as { userId?: string };
    return userId ?? null;
  } catch {
    return null;
  }
};

/**
 * Whose session an access token is, or null if it is not a good one. The role
 * comes from the database: the token does not say it. It throws if the
 * database cannot be asked: taken for a bad token, that would log everyone out.
 */
export const userOfAccessToken = async (token: unknown): Promise<UserT | null> => {
  const userId = typeof token === "string" ? userIdIn(token) : null;
  if (!userId) return null;
  return (await db.query.users.findFirst({ where: eq(users.id, userId) })) ?? null;
};
