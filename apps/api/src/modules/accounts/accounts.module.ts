/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "../../db/index";
import { createAuditLog } from "../../shared/infrastructure/audit/audit.adapter";
import { ChangePasswordHandler } from "./application/commands/change-password.handler";
import { ChangeRoleHandler } from "./application/commands/change-role.handler";
import { CreateApiTokenHandler } from "./application/commands/create-api-token.handler";
import { CreateUserHandler } from "./application/commands/create-user.handler";
import { DeleteUserHandler } from "./application/commands/delete-user.handler";
import { LoginHandler } from "./application/commands/login.handler";
import { LogoutHandler } from "./application/commands/logout.handler";
import { RefreshSessionHandler } from "./application/commands/refresh-session.handler";
import { RegisterHandler } from "./application/commands/register.handler";
import { ResetPasswordHandler } from "./application/commands/reset-password.handler";
import { RevokeApiTokenHandler } from "./application/commands/revoke-api-token.handler";
import { UpdateProfileHandler } from "./application/commands/update-profile.handler";
import { SessionStarter } from "./application/session-starter";
import { DrizzleApiTokenRepository } from "./infrastructure/persistence/drizzle-api-token.repository";
import { DrizzleUserRepository } from "./infrastructure/persistence/drizzle-user.repository";
import { bcryptPasswordHasher as passwords } from "./infrastructure/runtime/bcrypt-password-hasher";
import { jwtSessions as sessions } from "./infrastructure/runtime/jwt-sessions";
import { redisLoginAttempts as attempts } from "./infrastructure/runtime/redis-login-attempts";
import { randomTokenMaker as maker } from "./infrastructure/runtime/random-token-maker";
import { createApiTokensRouter } from "./infrastructure/trpc/api-tokens.router";
import { createAuthRouter } from "./infrastructure/trpc/auth.router";
import { createUsersRouter } from "./infrastructure/trpc/users.router";

const audit = createAuditLog(db);
const users = new DrizzleUserRepository(db);
const tokens = new DrizzleApiTokenRepository(db);
const starter = new SessionStarter(sessions, audit);

export const authRouter = createAuthRouter({
  users,
  register: new RegisterHandler(attempts, users, passwords, starter),
  login: new LoginHandler(attempts, users, passwords, starter),
  refresh: new RefreshSessionHandler(users, sessions),
  logout: new LogoutHandler(sessions, audit),
  changePassword: new ChangePasswordHandler(users, passwords, sessions, audit),
  updateProfile: new UpdateProfileHandler(users, audit),
});

export const userRouter = createUsersRouter({
  users,
  create: new CreateUserHandler(users, passwords, audit),
  updateRole: new ChangeRoleHandler(users, audit),
  resetPassword: new ResetPasswordHandler(users, passwords, sessions, audit),
  delete: new DeleteUserHandler(users, audit),
});

export const apiTokenRouter = createApiTokensRouter({
  tokens,
  create: new CreateApiTokenHandler(tokens, maker, audit),
  revoke: new RevokeApiTokenHandler(tokens, audit),
});
