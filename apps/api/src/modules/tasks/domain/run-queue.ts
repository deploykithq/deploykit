/** Port: hands a stored run to the worker. */
export interface RunQueue {
  enqueue(runId: string): Promise<void>;
  /** Runs that no worker has taken yet. */
  waiting(): Promise<string[]>;
}
