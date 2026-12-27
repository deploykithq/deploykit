import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiTokens, auditLogs, projectMembers, projects, users } from "../../../src/db/schema/index";

import type { DB } from "../../../src/db/index";
import type { UserT } from "../../../src/db/schema/index";

/**
 * What `auth.*`, `user.*` and `apiToken.*` promise their clients, checked
 * through the real appRouter and the real request context on a real database.
 * Written against the routers as they were before the module existed, so it
 * knows nothing of its layers.
 */

const h = vi.hoisted(() => {
  process.env.JWT_SECRET = "access-secret";
  process.env.JWT_REFRESH_SECRET = "refresh-secret";
  return {
    db: undefined as any,
    sessions: new Map<string, string>(),
    revoked: new Map<string, number>(),
    limited: [] as unknown[],
    isLimited: false,
    costs: [] as number[],
  };
});

vi.mock("../../../src/db/index", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("../../../src/shared/infrastructure/redis/redis", () => ({
  redis: {},
  isRateLimited: async (...args: unknown[]) => {
    h.limited.push(args);
    return h.isLimited;
  },
}));
vi.mock("../../../src/shared/infrastructure/queue/job-queue", () => ({
  createQueue: () => ({}),
}));
vi.mock("../../../src/modules/accounts/infrastructure/runtime/refresh-token-store", () => ({
  refreshTokenStore: {
    set: async (token: string, userId: string) => void h.sessions.set(token, userId),
    get: async (token: string) => h.sessions.get(token) ?? null,
    del: async (token: string) => void h.sessions.delete(token),
    revokeAll: async (userId: string, at: number) => void h.revoked.set(userId, at),
    revokedAt: async (userId: string) => h.revoked.get(userId) ?? 0,
  },
}));
// The real cost would take most of a second for each password.
vi.mock("bcryptjs", async (orig) => {
  const real = (await orig<{ default: typeof bcrypt }>()).default;
  const hash = (password: string, cost: number) => {
    h.costs.push(cost);
    return real.hash(password, 4);
  };
  return { default: { ...real, hash } };
});

let db: DB;
let close: () => Promise<void>;
let appRouter: typeof import("../../../src/routers/index").appRouter;
let createContext: typeof import("../../../src/trpc").createContext;

beforeAll(async () => {
  const { createTestDb } = await import("../../support/test-db");
  ({ db, close } = await createTestDb());
  h.db = db;
  ({ appRouter } = await import("../../../src/routers/index"));
  ({ createContext } = await import("../../../src/trpc"));
}, 60_000);
afterAll(() => close?.());

const MISSING = "00000000-0000-4000-8000-000000000000";
const PASSWORD = "correct horse";
const ROLES = ["viewer", "operator", "admin"] as const;
type Role = (typeof ROLES)[number];
const people = {} as Record<Role, UserT>;

/** As a request with that bearer would arrive. */
const bearer = async (token?: string) =>
  appRouter.createCaller(
    await createContext({
      headers: token ? { authorization: `Bearer ${token}` } : {},
      ip: "10.0.0.1",
    } as any),
  );
const as = (who: Role | "anonymous", apiToken: unknown = null) =>
  appRouter.createCaller({
    db,
    user: who === "anonymous" ? null : people[who],
    ip: "10.0.0.1",
    apiToken: apiToken as any,
  });
type Caller = ReturnType<typeof as>;

const code = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => err.code as string,
  );
/** Its code used to be INTERNAL_SERVER_ERROR for most of these. */
const message = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (err) => err.message as string,
  );
const audit = () => db.select().from(auditLogs).orderBy(asc(auditLogs.createdAt));
const lastAudit = async () => (await audit()).at(-1);
const row = (id: string) => db.query.users.findFirst({ where: eq(users.id, id) });
const publicRow = async (id: string) => {
  const { password: _, ...rest } = (await row(id))!;
  return rest;
};
const login = (email = "viewer@example.com", password = PASSWORD) =>
  as("anonymous").auth.login({ email, password });

beforeEach(async () => {
  await db.delete(projects);
  await db.delete(users);
  await db.delete(auditLogs);
  h.sessions.clear();
  h.revoked.clear();
  h.limited = [];
  h.isLimited = false;
  const password = await bcrypt.hash(PASSWORD, 13);
  for (const [i, role] of ROLES.entries()) {
    const [user] = await db
      .insert(users)
      .values({
        email: `${role}@example.com`,
        password,
        role,
        createdAt: new Date(Date.UTC(2026, 0, 1 + i)),
      })
      .returning();
    people[role] = user!;
  }
  h.costs = [];
});

describe("who may do what", () => {
  const forSessions: Record<string, (c: Caller) => Promise<unknown>> = {
    "auth.changePassword": (c) =>
      c.auth.changePassword({ currentPassword: PASSWORD, newPassword: "another one" }),
    "auth.updateProfile": (c) => c.auth.updateProfile({ email: "new@example.com" }),
    "apiToken.list": (c) => c.apiToken.list(),
    "apiToken.create": (c) => c.apiToken.create({ name: "t" }),
    "apiToken.revoke": (c) => c.apiToken.revoke({ id: MISSING }),
  };
  const forAdmins: Record<string, (c: Caller) => Promise<unknown>> = {
    "user.list": (c) => c.user.list(),
    "user.create": (c) =>
      c.user.create({ email: "x@example.com", password: PASSWORD, role: "viewer" }),
    "user.updateRole": (c) => c.user.updateRole({ id: people.viewer.id, role: "operator" }),
    "user.resetPassword": (c) =>
      c.user.resetPassword({ id: people.viewer.id, newPassword: "another one" }),
    "user.delete": (c) => c.user.delete({ id: people.viewer.id }),
  };
  const token = (scope: string) => ({ id: MISSING, name: "t", scope });
  const untouched = async () => {
    expect(await audit()).toEqual([]);
    expect(await db.select().from(users)).toHaveLength(3);
    expect(await db.select().from(apiTokens)).toEqual([]);
  };

  it.each(Object.keys(forSessions))("%s takes a session, not a token", async (name) => {
    const call = forSessions[name]!;
    expect(await code(call(as("anonymous")))).toBe("UNAUTHORIZED");
    for (const scope of ["read", "write"]) {
      expect(await code(call(as("admin", token(scope))))).toBe("FORBIDDEN");
    }
    await untouched();
    expect(await code(call(as("viewer")))).toBe(name === "apiToken.revoke" ? "NOT_FOUND" : "ok");
  });

  it.each(Object.keys(forAdmins))("%s takes an admin's session", async (name) => {
    const call = forAdmins[name]!;
    expect(await code(call(as("anonymous")))).toBe("UNAUTHORIZED");
    for (const caller of [as("viewer"), as("operator"), as("admin", token("write"))]) {
      expect(await code(call(caller))).toBe("FORBIDDEN");
    }
    await untouched();
    expect(await code(call(as("admin")))).toBe("ok");
  });

  it("me and logout take any credential", async () => {
    expect(await code(as("anonymous").auth.me())).toBe("UNAUTHORIZED");
    expect(await code(as("anonymous").auth.logout({ refreshToken: "x" }))).toBe("UNAUTHORIZED");
    expect(await as("viewer", token("read")).auth.me()).toEqual(await publicRow(people.viewer.id));
    expect(await code(as("viewer", token("read")).auth.logout({ refreshToken: "x" }))).toBe(
      "FORBIDDEN",
    );
  });
});

it("never gives a password away, not even hashed", async () => {
  const admin = as("admin");
  const answers = [
    await login(),
    await admin.auth.me(),
    await admin.auth.updateProfile({ email: "new@example.com" }),
    await admin.user.list(),
    await admin.user.create({ email: "x@example.com", password: PASSWORD, role: "viewer" }),
    await admin.user.updateRole({ id: people.viewer.id, role: "operator" }),
    await admin.user.resetPassword({ id: people.viewer.id, newPassword: "another one" }),
    await audit(),
  ];
  expect(JSON.stringify(answers)).not.toMatch(/\$2[aby]\$|"password"|correct horse|another one/);
});

describe("registering", () => {
  const register = () =>
    as("anonymous").auth.register({ email: "first@example.com", password: PASSWORD });

  it("makes the first user an admin", async () => {
    await db.delete(users);
    expect(await as("anonymous").auth.hasUsers()).toBe(false);
    const { user, accessToken, refreshToken } = await register();
    expect(user).toEqual(await publicRow(user.id));
    expect(user).toMatchObject({ email: "first@example.com", role: "admin" });
    expect(await bcrypt.compare(PASSWORD, (await row(user.id))!.password)).toBe(true);
    expect(h.costs).toEqual([13]);
    expect(h.sessions.get(refreshToken)).toBe(user.id);
    expect(await (await bearer(accessToken)).auth.me()).toEqual(user);
    expect(await lastAudit()).toMatchObject({
      action: "auth.register",
      userId: user.id,
      userEmail: "first@example.com",
      ip: "10.0.0.1",
    });
  });

  it("is closed to everyone else", async () => {
    expect(await as("anonymous").auth.hasUsers()).toBe(true);
    expect(await message(register())).toBe(
      "Registration disabled. Ask an admin to create your account.",
    );
    expect(await db.select().from(users)).toHaveLength(3);
  });

  it("refuses short passwords and what is not an email", async () => {
    await db.delete(users);
    const { register: attempt } = as("anonymous").auth;
    expect(await code(attempt({ email: "a@b.co", password: "short" }))).toBe("BAD_REQUEST");
    expect(await code(attempt({ email: "nope", password: PASSWORD }))).toBe("BAD_REQUEST");
  });
});

describe("sessions", () => {
  it("are not refused because the database is away: a 401 logs the web out", async () => {
    const { accessToken } = await login();
    const token = await as("viewer").apiToken.create({ name: "x", scope: "read" });
    h.db = {
      query: new Proxy({}, { get: () => ({ findFirst: () => Promise.reject(new Error("away")) }) }),
    };
    try {
      await expect(bearer(accessToken)).rejects.toThrow("away");
      await expect(bearer(token.token)).rejects.toThrow("away");
      // Without asking the database it is known to be a bad one.
      expect(await code((await bearer("nonsense")).auth.me())).toBe("UNAUTHORIZED");
    } finally {
      h.db = db;
    }
    expect(await code((await bearer(accessToken)).auth.me())).toBe("ok");
  });

  it("start with the right password", async () => {
    const { user, accessToken, refreshToken } = await login();
    expect(user).toEqual(await publicRow(people.viewer.id));
    const access = jwt.verify(accessToken, "access-secret") as jwt.JwtPayload;
    const refresh = jwt.verify(refreshToken, "refresh-secret") as jwt.JwtPayload;
    // The role is never in it: it would outlive a change.
    expect(Object.keys(access).sort()).toEqual(["exp", "iat", "userId"]);
    expect(access.userId).toBe(user.id);
    expect(access.exp! - access.iat!).toBe(15 * 60);
    expect(refresh.exp! - refresh.iat!).toBe(7 * 24 * 3600);
    expect(h.sessions).toEqual(new Map([[refreshToken, user.id]]));
    expect(await lastAudit()).toMatchObject({
      action: "auth.login",
      userId: user.id,
      ip: "10.0.0.1",
    });
  });

  it("do not say whether it was the email or the password", async () => {
    expect(await message(login("viewer@example.com", "wrong"))).toBe("Invalid credentials");
    expect(await message(login("nobody@example.com"))).toBe("Invalid credentials");
    expect(h.sessions.size).toBe(0);
    expect(await audit()).toEqual([]);
  });

  it("see a change of role at once", async () => {
    const { accessToken } = await login();
    await db.update(users).set({ role: "admin" }).where(eq(users.id, people.viewer.id));
    expect(await code((await bearer(accessToken)).user.list())).toBe("ok");
    await db.delete(users).where(eq(users.id, people.viewer.id));
    expect(await code((await bearer(accessToken)).auth.me())).toBe("UNAUTHORIZED");
  });

  it("take neither a refresh token nor a forged one as access", async () => {
    const { refreshToken, user } = await login();
    const forged = jwt.sign({ userId: user.id }, "guess");
    for (const token of [refreshToken, forged, "nonsense", undefined]) {
      expect(await code((await bearer(token)).auth.me())).toBe("UNAUTHORIZED");
    }
  });

  describe("are renewed", () => {
    const refresh = (refreshToken: string) => as("anonymous").auth.refresh({ refreshToken });
    /** As one from an earlier login: tokens of the same second are the same. */
    const earlier = (userId: string) => {
      const token = jwt.sign({ userId }, "refresh-secret", { expiresIn: "1d" });
      h.sessions.set(token, userId);
      return token;
    };

    it("once per refresh token", async () => {
      const old = earlier(people.viewer.id);
      const renewed = await refresh(old);
      expect(renewed.user).toEqual(await publicRow(people.viewer.id));
      expect(await code((await bearer(renewed.accessToken)).auth.me())).toBe("ok");
      expect(h.sessions).toEqual(new Map([[renewed.refreshToken, people.viewer.id]]));
      expect(await message(refresh(old))).toBe("Refresh token revoked or not found");
    });

    it("only with a refresh token that is ours and in use", async () => {
      const { accessToken } = await login();
      for (const token of ["nonsense", accessToken, jwt.sign({ userId: "x" }, "guess")]) {
        expect(await message(refresh(token))).toBe("Invalid refresh token");
      }
      const swapped = earlier(people.viewer.id);
      h.sessions.set(swapped, people.admin.id);
      expect(await message(refresh(swapped))).toBe("Refresh token revoked or not found");
      const gone = earlier(people.viewer.id);
      await db.delete(users).where(eq(users.id, people.viewer.id));
      expect(await message(refresh(gone))).toBe("User not found");
    });

    it("not after logging out", async () => {
      const { refreshToken } = await login();
      expect(await as("viewer").auth.logout({ refreshToken })).toEqual({ success: true });
      expect(await message(refresh(refreshToken))).toBe("Refresh token revoked or not found");
      expect(await lastAudit()).toMatchObject({
        action: "auth.logout",
        userId: people.viewer.id,
      });
    });
  });
});

it("counts every attempt to log in or register, however it is sent", async () => {
  await login();
  await message(login("viewer@example.com", "wrong"));
  await message(as("anonymous").auth.register({ email: "x@example.com", password: PASSWORD }));
  expect(h.limited).toEqual(Array(3).fill(["auth:10.0.0.1", 10, 60_000]));
  h.isLimited = true;
  const refused = (err: { code: string; message: string }) => `${err.code}: ${err.message}`;
  const expected = "TOO_MANY_REQUESTS: Too many attempts. Try again later.";
  // Not even with the right password.
  expect(await login().catch(refused)).toBe(expected);
  await db.delete(users);
  const { register } = as("anonymous").auth;
  expect(await register({ email: "x@example.com", password: PASSWORD }).catch(refused)).toBe(
    expected,
  );
  expect(await db.select().from(users)).toEqual([]);
});

describe("a new password", () => {
  const refresh = (refreshToken: string) => as("anonymous").auth.refresh({ refreshToken });

  it("closes every other session, and keeps the one that chose it", async () => {
    const [phone, laptop] = [await login(), await login()];
    const other = await login("admin@example.com");
    // From before tokens said when they were made to the millisecond.
    const legacy = jwt.sign({ userId: people.viewer.id }, "refresh-secret", { expiresIn: "1d" });
    h.sessions.set(legacy, people.viewer.id);
    const changed = await as("viewer").auth.changePassword({
      currentPassword: PASSWORD,
      newPassword: "another one",
    });
    for (const { refreshToken } of [phone, laptop, { refreshToken: legacy }]) {
      expect(await message(refresh(refreshToken))).toBe("Refresh token revoked or not found");
    }
    expect(await code((await bearer(changed.accessToken)).auth.me())).toBe("ok");
    const next = await refresh(changed.refreshToken);
    expect(await code(refresh(next.refreshToken))).toBe("ok");
    expect(await code(refresh(other.refreshToken))).toBe("ok");
  });

  it("closes them all when an admin chose it", async () => {
    const session = await login();
    await as("admin").user.resetPassword({ id: people.viewer.id, newPassword: "another one" });
    expect(await message(refresh(session.refreshToken))).toBe("Refresh token revoked or not found");
    const again = await login("viewer@example.com", "another one");
    expect(await code(refresh(again.refreshToken))).toBe("ok");
  });
});

describe("one's own account", () => {
  it("changes its password, given the current one", async () => {
    const change = (currentPassword: string) =>
      as("viewer").auth.changePassword({ currentPassword, newPassword: "another one" });
    expect(await message(change("wrong"))).toBe("Current password is incorrect");
    expect(await audit()).toEqual([]);
    expect(await change(PASSWORD)).toEqual({
      success: true,
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
    expect(h.costs).toEqual([13]);
    expect(await message(login())).toBe("Invalid credentials");
    expect(await code(login("viewer@example.com", "another one"))).toBe("ok");
    expect((await audit())[0]).toMatchObject({ action: "auth.change_password" });
  });

  it("changes its email, unless it is taken", async () => {
    const { auth } = as("viewer");
    expect(await message(auth.updateProfile({ email: "admin@example.com" }))).toBe(
      "Email already in use",
    );
    expect(await code(auth.updateProfile({ email: "viewer@example.com" }))).toBe("ok");
    const updated = await auth.updateProfile({ email: "new@example.com" });
    expect(updated).toEqual(await publicRow(people.viewer.id));
    expect(updated).toMatchObject({ email: "new@example.com", role: "viewer" });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(people.viewer.updatedAt.getTime());
    expect(await lastAudit()).toMatchObject({
      action: "auth.update_profile",
      metadata: { newEmail: "new@example.com" },
    });
  });

  it("cannot give itself a role", async () => {
    const input = { email: "new@example.com", role: "admin", id: people.admin.id };
    await as("viewer").auth.updateProfile(input);
    expect(await row(people.viewer.id)).toMatchObject({ role: "viewer", email: input.email });
    expect((await row(people.admin.id))!.email).toBe("admin@example.com");
  });
});

describe("managing users", () => {
  const admin = () => as("admin").user;

  it("lists them newest first", async () => {
    expect(await admin().list()).toEqual([
      await publicRow(people.admin.id),
      await publicRow(people.operator.id),
      await publicRow(people.viewer.id),
    ]);
  });

  it("creates one", async () => {
    const input = { email: "x@example.com", password: PASSWORD, role: "operator" as const };
    const created = await admin().create(input);
    expect(created).toEqual(await publicRow(created.id));
    expect(created).toMatchObject({ email: "x@example.com", role: "operator" });
    expect(h.costs).toEqual([13]);
    expect(await lastAudit()).toMatchObject({
      action: "user.create",
      resourceType: "user",
      resourceId: created.id,
      resourceName: "x@example.com",
      metadata: { role: "operator" },
    });
    expect(await code(login("x@example.com"))).toBe("ok");
    expect(await message(admin().create(input))).toBe("Email already in use");
  });

  it("changes a role, but not one's own", async () => {
    const { id } = people.viewer;
    expect(await admin().updateRole({ id, role: "admin" })).toEqual(await publicRow(id));
    expect((await row(id))!.role).toBe("admin");
    expect(await lastAudit()).toMatchObject({
      action: "user.update_role",
      resourceId: id,
      resourceName: "viewer@example.com",
      metadata: { newRole: "admin" },
    });
    expect(await message(admin().updateRole({ id: people.admin.id, role: "viewer" }))).toBe(
      "Cannot change your own role",
    );
    expect(await message(admin().updateRole({ id: MISSING, role: "viewer" }))).toBe(
      "User not found",
    );
  });

  it("resets a password, but not one's own", async () => {
    const reset = (id: string) => admin().resetPassword({ id, newPassword: "another one" });
    expect(await reset(people.viewer.id)).toEqual({ success: true });
    expect(h.costs).toEqual([13]);
    expect(await lastAudit()).toMatchObject({
      action: "user.reset_password",
      resourceId: people.viewer.id,
      resourceName: "viewer@example.com",
    });
    expect(await code(login("viewer@example.com", "another one"))).toBe("ok");
    expect(await message(reset(people.admin.id))).toBe(
      "Use the Change Password form for your own account",
    );
    expect(await message(reset(MISSING))).toBe("User not found");
  });

  it("deletes one with its memberships and tokens, but not oneself", async () => {
    const { id } = people.viewer;
    const [project] = await db.insert(projects).values({ name: "p" }).returning();
    await db.insert(projectMembers).values({ projectId: project!.id, userId: id, role: "viewer" });
    await as("viewer").apiToken.create({ name: "t" });
    expect(await admin().delete({ id })).toEqual({ success: true });
    expect(await row(id)).toBeUndefined();
    expect(await db.select().from(projectMembers)).toEqual([]);
    expect(await db.select().from(apiTokens)).toEqual([]);
    expect(await lastAudit()).toMatchObject({
      action: "user.delete",
      resourceType: "user",
      resourceId: id,
      resourceName: "viewer@example.com",
    });
    expect(await message(admin().delete({ id: people.admin.id }))).toBe(
      "Cannot delete your own account",
    );
    expect(await admin().delete({ id })).toEqual({ success: true });
  });
});

describe("API tokens", () => {
  const mine = () => as("viewer").apiToken;

  it("are shown once and stored hashed", async () => {
    const { token, ...created } = await mine().create({
      name: " bot ",
      scope: "write",
      expiresInDays: 2,
    });
    expect(token).toMatch(/^dk_[\w-]{43}$/);
    expect(created).toEqual({
      id: expect.any(String),
      name: "bot",
      tokenPrefix: token.slice(0, 10),
      scope: "write",
      expiresAt: expect.any(Date),
      lastUsedAt: null,
      createdAt: expect.any(Date),
    });
    expect(created.expiresAt!.getTime() - Date.now()).toBeGreaterThan(2 * 86_400_000 - 10_000);
    expect(created.expiresAt!.getTime() - Date.now()).toBeLessThanOrEqual(2 * 86_400_000);
    expect(await mine().list()).toEqual([created]);
    const [stored] = await db.select().from(apiTokens);
    expect(stored).toMatchObject({ userId: people.viewer.id });
    expect(JSON.stringify([stored, await audit()])).not.toContain(token);
    expect(await lastAudit()).toMatchObject({
      action: "api_token.create",
      resourceType: "api_token",
      resourceId: created.id,
      resourceName: "bot",
      metadata: { scope: "write", expiresAt: created.expiresAt!.toISOString() },
    });
    const plain = await mine().create({ name: "b" });
    expect(plain).toMatchObject({ scope: "read", expiresAt: null });
  });

  it("act as their user, until revoked or expired", async () => {
    const { token, id } = await mine().create({ name: "t" });
    expect(await (await bearer(token)).auth.me()).toMatchObject({ id: people.viewer.id });
    await db.update(apiTokens).set({ expiresAt: new Date() });
    expect(await code((await bearer(token)).auth.me())).toBe("UNAUTHORIZED");
    await db.update(apiTokens).set({ expiresAt: null });
    expect(await mine().revoke({ id })).toEqual({ success: true });
    expect(await lastAudit()).toMatchObject({
      action: "api_token.revoke",
      resourceId: id,
      resourceName: "t",
    });
    expect(await code((await bearer(token)).auth.me())).toBe("UNAUTHORIZED");
  });

  it("are each user's own", async () => {
    const { id } = await mine().create({ name: "t" });
    expect(await as("admin").apiToken.list()).toEqual([]);
    expect(await message(as("admin").apiToken.revoke({ id }))).toBe("API token not found");
    expect(await mine().list()).toHaveLength(1);
  });

  it("are 25 at most", async () => {
    await db.insert(apiTokens).values(
      Array.from({ length: 25 }, (_, i) => ({
        userId: people.viewer.id,
        name: `${i}`,
        tokenHash: `${i}`,
        tokenPrefix: "dk_",
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
      })),
    );
    expect(await message(mine().create({ name: "one more" }))).toBe(
      "You can have at most 25 API tokens. Revoke one first.",
    );
    expect((await mine().list()).map((t) => t.name).slice(0, 2)).toEqual(["24", "23"]);
    expect(await code(as("admin").apiToken.create({ name: "t" }))).toBe("ok");
  });
});
