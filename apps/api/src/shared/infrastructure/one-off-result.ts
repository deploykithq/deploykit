/** How a container that ran one command ended. */
export interface OneOffResultI {
  exitCode: number;
  containerId: string | null;
  timedOut: boolean;
}
