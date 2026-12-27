import { createTaskSchema, runAdHocSchema, updateTaskSchema } from "@deploykit/shared";

import { operatorProcedure, protectedProcedure, router } from "@/trpc";
import { CreateTaskCommand } from "@/modules/tasks/application/commands/create-task.command";
import { DeleteTaskCommand } from "@/modules/tasks/application/commands/delete-task.command";
import { RunAdHocCommand } from "@/modules/tasks/application/commands/run-ad-hoc.command";
import { RunTaskCommand } from "@/modules/tasks/application/commands/run-task.command";
import { UpdateTaskCommand } from "@/modules/tasks/application/commands/update-task.command";
import { GetRunOutputQuery } from "@/modules/tasks/application/queries/get-run-output.query";
import { ListRunsQuery } from "@/modules/tasks/application/queries/list-runs.query";
import { ListTasksQuery } from "@/modules/tasks/application/queries/list-tasks.query";
import { listRunsDto } from "@/modules/tasks/infrastructure/trpc/dto/list-runs.dto";
import { listTasksDto } from "@/modules/tasks/infrastructure/trpc/dto/list-tasks.dto";
import { previewCronDto } from "@/modules/tasks/infrastructure/trpc/dto/preview-cron.dto";
import { byIdDto } from "@/modules/tasks/infrastructure/trpc/dto/task-id.dto";

import type { CreateTaskHandler } from "@/modules/tasks/application/commands/create-task.handler";
import type { DeleteTaskHandler } from "@/modules/tasks/application/commands/delete-task.handler";
import type { RunAdHocHandler } from "@/modules/tasks/application/commands/run-ad-hoc.handler";
import type { RunTaskHandler } from "@/modules/tasks/application/commands/run-task.handler";
import type { UpdateTaskHandler } from "@/modules/tasks/application/commands/update-task.handler";
import type { GetRunOutputHandler } from "@/modules/tasks/application/queries/get-run-output.handler";
import type { ListRunsHandler } from "@/modules/tasks/application/queries/list-runs.handler";
import type { ListTasksHandler } from "@/modules/tasks/application/queries/list-tasks.handler";
import type { PreviewCronHandler } from "@/modules/tasks/application/queries/preview-cron.handler";

interface TaskHandlersI<TRun> {
  list: ListTasksHandler;
  previewCron: PreviewCronHandler;
  create: CreateTaskHandler;
  update: UpdateTaskHandler;
  delete: DeleteTaskHandler;
  runNow: RunTaskHandler;
  runAdHoc: RunAdHocHandler;
  runs: ListRunsHandler<TRun>;
  runOutput: GetRunOutputHandler;
}

/**
 * Each handler checks the caller's role in the project. Whatever defines or
 * runs a command is an `operatorProcedure` as well: it is as powerful as the
 * web terminal, which takes the global role. Without it, a global viewer who
 * is operator of one project could run anything.
 */
export const createTasksRouter = <TRun>(handlers: TaskHandlersI<TRun>) =>
  router({
    list: protectedProcedure
      .input(listTasksDto)
      .query(({ ctx, input }) => handlers.list.execute(new ListTasksQuery(ctx, input.target))),

    previewCron: protectedProcedure
      .input(previewCronDto)
      .query(({ input }) => handlers.previewCron.execute(input.cron, input.timezone)),

    create: operatorProcedure
      .input(createTaskSchema)
      .mutation(({ ctx, input }) => handlers.create.execute(new CreateTaskCommand(ctx, input))),

    update: operatorProcedure
      .input(updateTaskSchema)
      .mutation(({ ctx, input: { id, ...changes } }) =>
        handlers.update.execute(new UpdateTaskCommand(ctx, id, changes)),
      ),

    delete: operatorProcedure.input(byIdDto).mutation(async ({ ctx, input }) => {
      await handlers.delete.execute(new DeleteTaskCommand(ctx, input.id));
      return { success: true };
    }),

    runNow: operatorProcedure
      .input(byIdDto)
      .mutation(({ ctx, input }) => handlers.runNow.execute(new RunTaskCommand(ctx, input.id))),

    runAdHoc: operatorProcedure
      .input(runAdHocSchema)
      .mutation(({ ctx, input }) =>
        handlers.runAdHoc.execute(
          new RunAdHocCommand(ctx, input.target, input.command, input.timeoutSeconds),
        ),
      ),

    runs: protectedProcedure
      .input(listRunsDto)
      .query(({ ctx, input }) =>
        handlers.runs.execute(new ListRunsQuery(ctx, input.target, input.limit, input.taskId)),
      ),

    runOutput: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.runOutput.execute(new GetRunOutputQuery(ctx, input.id))),
  });
