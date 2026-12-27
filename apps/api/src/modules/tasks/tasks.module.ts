/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { CreateTaskHandler } from "@/modules/tasks/application/commands/create-task.handler";
import { DeleteTaskHandler } from "@/modules/tasks/application/commands/delete-task.handler";
import { ExecuteQueuedRunHandler } from "@/modules/tasks/application/commands/execute-queued-run.handler";
import { ExecuteScheduledTaskHandler } from "@/modules/tasks/application/commands/execute-scheduled-task.handler";
import { RecoverInterruptedRunsHandler } from "@/modules/tasks/application/commands/recover-interrupted-runs.handler";
import { RunAdHocHandler } from "@/modules/tasks/application/commands/run-ad-hoc.handler";
import { RunTaskHandler } from "@/modules/tasks/application/commands/run-task.handler";
import { UpdateTaskHandler } from "@/modules/tasks/application/commands/update-task.handler";
import { GetRunOutputHandler } from "@/modules/tasks/application/queries/get-run-output.handler";
import { ListRunsHandler } from "@/modules/tasks/application/queries/list-runs.handler";
import { ListTasksHandler } from "@/modules/tasks/application/queries/list-tasks.handler";
import { PreviewCronHandler } from "@/modules/tasks/application/queries/preview-cron.handler";
import { RunExecutor } from "@/modules/tasks/application/run-executor";
import { TaskGuard } from "@/modules/tasks/application/task-guard";
import { DrizzleStackServices } from "@/modules/tasks/infrastructure/persistence/drizzle-stack-services";
import { DrizzleTaskRunReadModel } from "@/modules/tasks/infrastructure/persistence/drizzle-task-run.read-model";
import { DrizzleTaskRunRepository } from "@/modules/tasks/infrastructure/persistence/drizzle-task-run.repository";
import { DrizzleTaskRepository } from "@/modules/tasks/infrastructure/persistence/drizzle-task.repository";
import {
  bullmqRunQueue as queue,
  bullmqTaskSchedule as schedule,
} from "@/modules/tasks/infrastructure/runtime/bullmq-tasks";
import { ContainerCommandRunner } from "@/modules/tasks/infrastructure/runtime/container-command-runner";
import { LiveRunOutputs } from "@/modules/tasks/infrastructure/runtime/live-run-outputs";
import { parserCronCalendar as calendar } from "@/modules/tasks/infrastructure/runtime/parser-cron-calendar";
import { ProjectRunEvents } from "@/modules/tasks/infrastructure/runtime/project-run-events";
import { projectTaskAccess } from "@/modules/tasks/infrastructure/runtime/project-task-access";
import { startWorker } from "@/modules/tasks/infrastructure/runtime/task.worker";
import { createTasksRouter } from "@/modules/tasks/infrastructure/trpc/tasks.router";

const audit = createAuditLog(db);
const tasks = new DrizzleTaskRepository(db);
const runs = new DrizzleTaskRunRepository(db);
const views = new DrizzleTaskRunReadModel(db);
const guard = new TaskGuard(projectTaskAccess, tasks, new DrizzleStackServices(db));

export const taskRouter = createTasksRouter({
  list: new ListTasksHandler(guard, tasks, calendar),
  previewCron: new PreviewCronHandler(calendar),
  create: new CreateTaskHandler(guard, tasks, calendar, schedule, audit),
  update: new UpdateTaskHandler(guard, tasks, calendar, schedule, audit),
  delete: new DeleteTaskHandler(guard, tasks, schedule, audit),
  runNow: new RunTaskHandler(guard, runs, queue, audit),
  runAdHoc: new RunAdHocHandler(guard, runs, queue, audit),
  runs: new ListRunsHandler(guard, views),
  runOutput: new GetRunOutputHandler(guard, views),
});

export const startTaskWorker = (): Promise<void> => {
  const runner = new ContainerCommandRunner(db);
  const executor = new RunExecutor(
    tasks,
    runs,
    runner,
    new LiveRunOutputs(db),
    new ProjectRunEvents(db),
  );
  return startWorker(
    new RecoverInterruptedRunsHandler(tasks, runs, queue, runner),
    new ExecuteScheduledTaskHandler(tasks, runs, executor),
    new ExecuteQueuedRunHandler(runs, executor),
  );
};

export { restoreTaskSchedules } from "@/modules/tasks/infrastructure/runtime/task-queue";
