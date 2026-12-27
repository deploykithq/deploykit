import { protectedProcedure, publicProcedure, router, sessionProcedure } from "../../../../trpc";
import { ChangePasswordCommand } from "../../application/commands/change-password.command";
import { LoginCommand } from "../../application/commands/login.command";
import { LogoutCommand } from "../../application/commands/logout.command";
import { RegisterCommand } from "../../application/commands/register.command";
import { UpdateProfileCommand } from "../../application/commands/update-profile.command";
import { User } from "../../domain/user.entity";
import {
  changePasswordDto,
  loginDto,
  refreshTokenDto,
  registerDto,
  updateProfileDto,
} from "./dto/auth.dto";

import type { ChangePasswordHandler } from "../../application/commands/change-password.handler";
import type { LoginHandler } from "../../application/commands/login.handler";
import type { LogoutHandler } from "../../application/commands/logout.handler";
import type { RefreshSessionHandler } from "../../application/commands/refresh-session.handler";
import type { RegisterHandler } from "../../application/commands/register.handler";
import type { UpdateProfileHandler } from "../../application/commands/update-profile.handler";
import type { UserRepository } from "../../domain/user.repository";

interface AuthHandlersI {
  users: UserRepository;
  register: RegisterHandler;
  login: LoginHandler;
  refresh: RefreshSessionHandler;
  logout: LogoutHandler;
  changePassword: ChangePasswordHandler;
  updateProfile: UpdateProfileHandler;
}

/** Changing an account takes a session: a leaked API token must not lock its owner out. */
export const createAuthRouter = (handlers: AuthHandlersI) =>
  router({
    hasUsers: publicProcedure.query(async () => !(await handlers.users.isEmpty())),

    register: publicProcedure
      .input(registerDto)
      .mutation(({ ctx, input }) =>
        handlers.register.execute(new RegisterCommand(ctx.ip, input.email, input.password)),
      ),

    login: publicProcedure
      .input(loginDto)
      .mutation(({ ctx, input }) =>
        handlers.login.execute(new LoginCommand(ctx.ip, input.email, input.password)),
      ),

    me: protectedProcedure.query(({ ctx }) => new User(ctx.user).toPublic()),

    // Public: it is called once the access token has expired.
    refresh: publicProcedure
      .input(refreshTokenDto)
      .mutation(({ input }) => handlers.refresh.execute(input.refreshToken)),

    logout: protectedProcedure.input(refreshTokenDto).mutation(async ({ ctx, input }) => {
      await handlers.logout.execute(new LogoutCommand(ctx, input.refreshToken));
      return { success: true };
    }),

    changePassword: sessionProcedure.input(changePasswordDto).mutation(async ({ ctx, input }) => {
      const session = await handlers.changePassword.execute(
        new ChangePasswordCommand(ctx, input.currentPassword, input.newPassword),
      );
      // The one the caller had is closed, like all the others.
      return { success: true, ...session };
    }),

    updateProfile: sessionProcedure
      .input(updateProfileDto)
      .mutation(({ ctx, input }) =>
        handlers.updateProfile.execute(new UpdateProfileCommand(ctx, input.email)),
      ),
  });
