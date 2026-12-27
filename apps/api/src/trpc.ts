import { initTRPC, TRPCError } from "@trpc/server";

import { db } from "./db/index";
import { DomainError } from "./shared/domain/errors";
import {
  isApiToken,
  resolveApiToken,
  tokenAllowsCall,
  userOfAccessToken,
} from "./modules/accounts/accounts.api";
import { clientIp } from "./shared/infrastructure/http/client-ip";

import type { UserT } from "./db/schema/index";
import type { ApiTokenContextT } from "./modules/accounts/accounts.api";
import type { FastifyRequest } from "fastify";

export interface Context {
  db: typeof db;
  user: UserT | null;
  ip: string;
  /** Set when the request authenticated with an API token instead of a session. */
  apiToken: ApiTokenContextT | null;
}

/** The credential of a request, or none if it is not a good one. */
const authenticate = async ({
  headers,
}: FastifyRequest): Promise<Pick<Context, "user" | "apiToken">> => {
  const nobody = { user: null, apiToken: null };
  if (!headers.authorization?.startsWith("Bearer ")) return nobody;
  const token = headers.authorization.slice("Bearer ".length);
  // An API token acts as its user: the role still comes from the DB.
  if (isApiToken(token)) return (await resolveApiToken(db, token)) ?? nobody;
  return { user: await userOfAccessToken(token), apiToken: null };
};

/** It throws if the database is away: a 401 would log everyone out of the web. */
const createContext = async (req: FastifyRequest): Promise<Context> => ({
  db,
  ip: clientIp(req),
  ...(await authenticate(req)),
});

const t = initTRPC.context<Context>().create();

const router = t.router;

/** Use cases throw transport-agnostic errors; clients see the tRPC ones. */
const translateDomainErrors = t.middleware(async ({ next }) => {
  const result = await next();
  if (!result.ok && result.error.cause instanceof DomainError) {
    const { code, message } = result.error.cause;
    throw new TRPCError({ code, message, cause: result.error.cause });
  }
  return result;
});

const publicProcedure = t.procedure.use(translateDomainErrors);

/**
 * A `read` API token may only call queries. Checked by every authenticated
 * procedure builder, so no router has to remember it.
 */
const assertTokenAllowsCall = (
  ctx: Context,
  type: "query" | "mutation" | "subscription",
) => {
  if (!tokenAllowsCall(ctx.apiToken, type)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This API token is read-only",
    });
  }
};

const isAuthenticated = t.middleware(({ ctx, type, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  assertTokenAllowsCall(ctx, type);
  return next({ ctx: { ...ctx, user: ctx.user } });
});

/**
 * Account management (password, email, API tokens, users) needs a real
 * session: a leaked token must not be able to mint more tokens or lock its
 * owner out.
 */
const isSession = t.middleware(({ ctx, next }) => {
  if (ctx.apiToken) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This action is not available to API tokens",
    });
  }
  return next();
});

const isAdmin = t.middleware(({ ctx, type, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  assertTokenAllowsCall(ctx, type);
  if (ctx.user.role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Admin access required",
    });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

const isOperatorOrAbove = t.middleware(({ ctx, type, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Not authenticated" });
  }
  assertTokenAllowsCall(ctx, type);
  if (ctx.user.role !== "admin" && ctx.user.role !== "operator") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Operator access required",
    });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});

const adminProcedure = publicProcedure.use(isAdmin);
const operatorProcedure = publicProcedure.use(isOperatorOrAbove);
const protectedProcedure = publicProcedure.use(isAuthenticated);
/** Authenticated with a session, never an API token. */
const sessionProcedure = protectedProcedure.use(isSession);
/** Global admin with a session, never an API token. */
const adminSessionProcedure = adminProcedure.use(isSession);

export {
  createContext,
  router,
  publicProcedure,
  protectedProcedure,
  adminProcedure,
  operatorProcedure,
  sessionProcedure,
  adminSessionProcedure,
};
