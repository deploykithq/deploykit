/** Port: hands a stored run to the worker. */
export interface RunQueue {
  enqueue(runId: string): Promise<void>;
}
