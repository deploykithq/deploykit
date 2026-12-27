import { eq } from "drizzle-orm";

import { applications, composeServices, databases } from "@/db/schema/index";
import { emitTaskStatus } from "@/shared/infrastructure/realtime/socket";
import { fireNotification } from "@/modules/notifications/notifications.api";
import { targetOf } from "@/modules/tasks/domain/task-target";

import type { DB } from "@/db/index";
import type { RunEvents } from "@/modules/tasks/domain/run-events";
import type { TaskRun } from "@/modules/tasks/domain/task-run.entity";
import type { TaskTarget } from "@/modules/tasks/domain/task-target";

const columns = { projectId: true } as const;

export class ProjectRunEvents implements RunEvents {
  constructor(private readonly db: DB) {}

  finished(run: TaskRun): void {
    emitTaskStatus(run.id, run.status, run.toState().exitCode);
  }

  async failed(run: TaskRun): Promise<void> {
    try {
      await this.notify(run);
    } catch {
      // The run is recorded either way.
    }
  }

  private async notify(run: TaskRun): Promise<void> {
    const { command, exitCode, status, taskName } = run.toState();
    const service = await this.serviceOf(targetOf(run.toState()));
    if (!service) return;
    await fireNotification({
      event: "task.failed",
      projectId: service.projectId,
      title: `Task failed: ${taskName ?? "Ad-hoc command"}`,
      message:
        status === "timed_out"
          ? `"${command}" timed out.`
          : `"${command}" exited with code ${exitCode ?? "unknown"}.`,
      meta: { taskRunId: run.id, command, exitCode },
    });
  }

  private serviceOf({ kind, id }: TaskTarget): Promise<{ projectId: string } | undefined> {
    const { query } = this.db;
    if (kind === "application") {
      return query.applications.findFirst({ where: eq(applications.id, id), columns });
    }
    return kind === "compose"
      ? query.composeServices.findFirst({ where: eq(composeServices.id, id), columns })
      : query.databases.findFirst({ where: eq(databases.id, id), columns });
  }
}
