import type { CommandResult, TaskRun } from "./task-run.entity";

/** Port: runs commands, each in a new container of its service's image. */
export interface CommandRunner {
  /** Rejects, with a message for the user, if the command could not start. */
  run(run: TaskRun, print: (text: string) => void): Promise<CommandResult>;
  /** Stops what is left of a run nobody watches any more, if it can be found. Never fails. */
  abandon(run: TaskRun): Promise<void>;
}
