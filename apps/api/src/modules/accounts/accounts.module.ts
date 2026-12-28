/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { ChangePasswordHandler } from "@/modules/accounts/application/commands/change-password.handler";
import { ChangeRoleHandler } from "@/modules/accounts/application/commands/change-role.handler";
import { CreateApiTokenHandler } from "@/modules/accounts/application/commands/create-api-token.handler";
import { CreateUserHandler } from "@/modules/accounts/application/commands/create-user.handler";
import { DeleteUserHandler } from "@/modules/accounts/application/commands/delete-user.handler";
import { LoginHandler } from "@/modules/accounts/application/commands/login.handler";
import { LogoutHandler } from "@/modules/accounts/application/commands/logout.handler";
import { RefreshSessionHandler } from "@/modules/accounts/application/commands/refresh-session.handler";
import { RegisterHandler } from "@/modules/accounts/application/commands/register.handler";
import { ResetPasswordHandler } from "@/modules/accounts/application/commands/reset-password.handler";
import { RevokeApiTokenHandler } from "@/modules/accounts/application/commands/revoke-api-token.handler";
import { UpdateProfileHandler } from "@/modules/accounts/application/commands/update-profile.handler";
import { SessionStarter } from "@/modules/accounts/application/session-starter";
import { DrizzleApiTokenRepository } from "@/modules/accounts/infrastructure/persistence/drizzle-api-token.repository";
import { DrizzleUserRepository } from "@/modules/accounts/infrastructure/persistence/drizzle-user.repository";
import { bcryptPasswordHasher as passwords } from "@/modules/accounts/infrastructure/runtime/bcrypt-password-hasher";
import { jwtSessions as sessions } from "@/modules/accounts/infrastructure/runtime/jwt-sessions";
import { redisLoginAttempts as attempts } from "@/modules/accounts/infrastructure/runtime/redis-login-attempts";
import { randomTokenMaker as maker } from "@/modules/accounts/infrastructure/runtime/random-token-maker";
import { createApiTokensRouter } from "@/modules/accounts/infrastructure/trpc/api-tokens.router";
import { createAuthRouter } from "@/modules/accounts/infrastructure/trpc/auth.router";
import { createUsersRouter } from "@/modules/accounts/infrastructure/trpc/users.router";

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
