import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate, canView } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectRole } from "@/shared/domain/project-role";
import type { StackServices } from "@/modules/tasks/domain/stack-services";
import type { TaskAccess } from "@/modules/tasks/domain/task-access";
import type { Task } from "@/modules/tasks/domain/task.entity";
import type { TaskRepository } from "@/modules/tasks/domain/task.repository";
import type { TaskTarget } from "@/modules/tasks/domain/task-target";

export const targetNotFound = () => new DomainError("NOT_FOUND", "Task target not found");

/**
 * Decides who may do what on a service, by their role in its project.
 *
 * Running a command is as powerful as a terminal, so it takes the global role
 * as well; the router enforces that one.
 */
export class TaskGuard {
  constructor(
    private readonly access: TaskAccess,
    private readonly tasks: TaskRepository,
    private readonly stacks: StackServices,
  ) {}

  /** Whoever has no role cannot tell whether the service exists. */
  async requireRole(actor: Actor, target: TaskTarget): Promise<ProjectRole> {
    const role = await this.access.roleOn(actor.user, target);
    if (!role || !canView(role)) throw targetNotFound();
    return role;
  }

  /** For running new commands: the caller may, and a stack has that service. */
  async assertCanRunIn(actor: Actor, target: TaskTarget): Promise<void> {
    assertCanOperate(await this.requireRole(actor, target));
    if (target.kind !== "compose") return;

    const services = await this.stacks.namesIn(target.id);
    if (!services) throw targetNotFound();
    if (!services.includes(target.serviceName!)) {
      throw new DomainError(
        "BAD_REQUEST",
        `This stack has no service named "${target.serviceName}". Available: ${services.join(", ")}`,
      );
    }
  }

  async findOperable(actor: Actor, taskId: string): Promise<Task> {
    const task = await this.tasks.findById(taskId);
    if (!task) throw targetNotFound();
    assertCanOperate(await this.requireRole(actor, task.target));
    return task;
  }
}
