import type { Task } from "./task.entity";
import type { TaskTarget } from "./task-target";

/** Port: where tasks are kept. */
export interface TaskRepository {
  findById(id: string): Promise<Task | null>;
  /** Newest first. */
  listOf(target: TaskTarget): Promise<Task[]>;
  save(task: Task): Promise<void>;
  /** Its runs stay. */
  delete(id: string): Promise<void>;
  /** Not an edit, so it leaves `updatedAt` alone. */
  recordOutcome(taskId: string, status: string): Promise<void>;
}
