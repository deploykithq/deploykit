import { ownerOf, targetOf } from "./task-target";

import type { TaskOwner, TaskTarget } from "./task-target";

export interface TaskState extends TaskOwner {
  id: string;
  name: string;
  command: string;
  /** Null for a saved command that only runs when asked to. */
  cron: string | null;
  timezone: string;
  enabled: boolean;
  timeoutSeconds: number;
  lastRunAt: Date | null;
  lastStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewTask {
  target: TaskTarget;
  name: string;
  command: string;
  cron?: string | null;
  timezone: string;
  enabled: boolean;
  timeoutSeconds: number;
}

export type TaskChanges = Partial<Omit<NewTask, "target">>;

/** A named command on one service, with an optional cron. */
export class Task {
  constructor(private state: TaskState) {}

  static create({ target, cron, ...input }: NewTask): Task {
    const now = new Date();
    return new Task({
      ...ownerOf(target),
      ...input,
      id: crypto.randomUUID(),
      cron: cron ?? null,
      lastRunAt: null,
      lastStatus: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  get id(): string {
    return this.state.id;
  }

  get name(): string {
    return this.state.name;
  }

  get command(): string {
    return this.state.command;
  }

  get target(): TaskTarget {
    return targetOf(this.state);
  }

  get cron(): string | null {
    return this.state.cron;
  }

  get timezone(): string {
    return this.state.timezone;
  }

  get enabled(): boolean {
    return this.state.enabled;
  }

  /** What is left undefined stays as it is; a null cron takes the schedule away. */
  change(changes: TaskChanges): void {
    const given = Object.entries(changes).filter(([, value]) => value !== undefined);
    this.state = { ...this.state, ...Object.fromEntries(given), updatedAt: new Date() };
  }

  toState(): TaskState {
    return { ...this.state };
  }
}
