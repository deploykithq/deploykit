import { Task } from "@/modules/tasks/domain/task.entity";
import { viewOf } from "@/modules/tasks/application/task-view";

import type { CronCalendar } from "@/modules/tasks/domain/cron-calendar";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";
import type { TaskSchedule } from "@/modules/tasks/domain/task-schedule";
import type { TaskAudit } from "@/modules/tasks/application/task-audit";
import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { TaskView } from "@/modules/tasks/application/task-view";
import type { CreateTaskCommand } from "./create-task.command";

export class CreateTaskHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly tasks: TaskRepository,
    private readonly calendar: CronCalendar,
    private readonly schedule: TaskSchedule,
    private readonly audit: TaskAudit,
  ) {}

  async execute({ actor, input }: CreateTaskCommand): Promise<TaskView> {
    await this.guard.assertCanRunIn(actor, input.target);
    const task = Task.create(input);
    if (task.cron) this.calendar.assertValid(task.cron, task.timezone);

    await this.tasks.save(task);
    await this.schedule.apply(task);
    await this.audit.record(actor, {
      action: "task.create",
      resourceType: "task",
      resourceId: task.id,
      resourceName: task.name,
      metadata: { command: task.command, cron: task.cron },
    });
    return viewOf(task, this.calendar);
  }
}
