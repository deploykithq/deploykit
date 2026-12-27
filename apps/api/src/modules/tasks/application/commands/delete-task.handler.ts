import type { TaskRepository } from "../../domain/task.repository";
import type { TaskSchedule } from "../../domain/task-schedule";
import type { TaskAudit } from "../task-audit";
import type { TaskGuard } from "../task-guard";
import type { DeleteTaskCommand } from "./delete-task.command";

export class DeleteTaskHandler {
  constructor(
    private readonly guard: TaskGuard,
    private readonly tasks: TaskRepository,
    private readonly schedule: TaskSchedule,
    private readonly audit: TaskAudit,
  ) {}

  async execute({ actor, taskId }: DeleteTaskCommand): Promise<void> {
    const task = await this.guard.findOperable(actor, taskId);
    await this.schedule.remove(task.id);
    await this.tasks.delete(task.id);
    await this.audit.record(actor, {
      action: "task.delete",
      resourceType: "task",
      resourceId: task.id,
      resourceName: task.name,
    });
  }
}
