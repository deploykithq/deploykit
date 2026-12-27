import { createTaskSchema, runAdHocSchema, updateTaskSchema } from "@deploykit/shared";

import { operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import { CreateTaskCommand } from "../../application/commands/create-task.command";
import { DeleteTaskCommand } from "../../application/commands/delete-task.command";
import { RunAdHocCommand } from "../../application/commands/run-ad-hoc.command";
import { RunTaskCommand } from "../../application/commands/run-task.command";
import { UpdateTaskCommand } from "../../application/commands/update-task.command";
import { GetRunOutputQuery } from "../../application/queries/get-run-output.query";
import { ListRunsQuery } from "../../application/queries/list-runs.query";
import { ListTasksQuery } from "../../application/queries/list-tasks.query";
import { listRunsDto } from "./dto/list-runs.dto";
import { listTasksDto } from "./dto/list-tasks.dto";
import { previewCronDto } from "./dto/preview-cron.dto";
import { byIdDto } from "./dto/task-id.dto";

import type { CreateTaskHandler } from "../../application/commands/create-task.handler";
import type { DeleteTaskHandler } from "../../application/commands/delete-task.handler";
import type { RunAdHocHandler } from "../../application/commands/run-ad-hoc.handler";
import type { RunTaskHandler } from "../../application/commands/run-task.handler";
import type { UpdateTaskHandler } from "../../application/commands/update-task.handler";
import type { GetRunOutputHandler } from "../../application/queries/get-run-output.handler";
import type { ListRunsHandler } from "../../application/queries/list-runs.handler";
import type { ListTasksHandler } from "../../application/queries/list-tasks.handler";
import type { PreviewCronHandler } from "../../application/queries/preview-cron.handler";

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
