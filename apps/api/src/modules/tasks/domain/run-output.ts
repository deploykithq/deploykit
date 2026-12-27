import type { PrintedOutput } from "./task-run.entity";

export interface RunOutput {
  print(text: string): void;
  /** What was printed, or the end of it if it was long. */
  close(): PrintedOutput;
}

/** Port: shows what a run prints while it runs, live and to whoever comes later. */
export interface RunOutputs {
  open(runId: string): RunOutput;
}
