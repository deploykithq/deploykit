import { viewOf } from "@/modules/tasks/application/task-view";

import type { CronCalendar } from "@/modules/tasks/domain/cron-calendar";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";
import type { TaskGuard } from "@/modules/tasks/application/task-guard";
import type { TaskView } from "@/modules/tasks/application/task-view";
import type { ListTasksQuery } from "./list-tasks.query";

export class ListTasksHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly tasks: TaskRepository,
    private readonly calendar: CronCalendar,
  ) {}

  async execute({ actor, target }: ListTasksQuery): Promise<TaskView[]> {
    await this.guard.requireRole(actor, target);
    return (await this.tasks.listOf(target)).map((task) => viewOf(task, this.calendar));
  }
}
