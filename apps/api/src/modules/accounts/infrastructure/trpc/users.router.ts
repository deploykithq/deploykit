import { createUserSchema, updateUserRoleSchema } from "@deploykit/shared";

import { adminSessionProcedure, router } from "../../../../trpc";
import { ChangeRoleCommand } from "../../application/commands/change-role.command";
import { CreateUserCommand } from "../../application/commands/create-user.command";
import { DeleteUserCommand } from "../../application/commands/delete-user.command";
import { ResetPasswordCommand } from "../../application/commands/reset-password.command";
import { byIdDto } from "./dto/id.dto";
import { resetPasswordDto } from "./dto/reset-password.dto";

import type { ChangeRoleHandler } from "../../application/commands/change-role.handler";
import type { CreateUserHandler } from "../../application/commands/create-user.handler";
import type { DeleteUserHandler } from "../../application/commands/delete-user.handler";
import type { ResetPasswordHandler } from "../../application/commands/reset-password.handler";
import type { UserRepository } from "../../domain/user.repository";

interface UserHandlersI {
  users: UserRepository;
  create: CreateUserHandler;
  updateRole: ChangeRoleHandler;
  resetPassword: ResetPasswordHandler;
  delete: DeleteUserHandler;
}

/** An API token never manages users, whoever it belongs to. */
export const createUsersRouter = (handlers: UserHandlersI) =>
  router({
    list: adminSessionProcedure.query(async () =>
      (await handlers.users.list()).map((user) => user.toPublic()),
    ),

    create: adminSessionProcedure
      .input(createUserSchema)
      .mutation(({ ctx, input }) =>
        handlers.create.execute(
          new CreateUserCommand(ctx, input.email, input.password, input.role),
        ),
      ),

    updateRole: adminSessionProcedure
      .input(updateUserRoleSchema)
      .mutation(({ ctx, input }) =>
        handlers.updateRole.execute(new ChangeRoleCommand(ctx, input.id, input.role)),
      ),

    resetPassword: adminSessionProcedure
      .input(resetPasswordDto)
      .mutation(async ({ ctx, input }) => {
        await handlers.resetPassword.execute(
          new ResetPasswordCommand(ctx, input.id, input.newPassword),
        );
        return { success: true };
      }),

    delete: adminSessionProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteUserCommand(ctx, input.id));
      return { success: true };
    }),
  });
