import { viewOf } from "../task-view";

import type { CronCalendar } from "../../domain/cron-calendar";
import type { TaskRepository } from "../../domain/task.repository";
import type { TaskSchedule } from "../../domain/task-schedule";
import type { TaskAudit } from "../task-audit";
import type { TaskGuard } from "../task-guard";
import type { TaskView } from "../task-view";
import type { UpdateTaskCommand } from "./update-task.command";

export class UpdateTaskHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly tasks: TaskRepository,
    private readonly calendar: CronCalendar,
    private readonly schedule: TaskSchedule,
    private readonly audit: TaskAudit,
  ) {}

  async execute({ actor, taskId, changes }: UpdateTaskCommand): Promise<TaskView> {
    const task = await this.guard.findOperable(actor, taskId);
    task.change(changes);
    if (task.cron) this.calendar.assertValid(task.cron, task.timezone);

    await this.tasks.save(task);
    await this.schedule.apply(task);
    await this.audit.record(actor, {
      action: "task.update",
      resourceType: "task",
      resourceId: task.id,
      resourceName: task.name,
    });
    return viewOf(task, this.calendar);
  }
}
