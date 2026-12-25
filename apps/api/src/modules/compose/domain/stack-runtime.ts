import type { Stack } from "./stack.entity";

export interface StackContainer {
  id: string;
  name: string;
  state: string;
}

/** Port: a stack's containers, on whichever server they run. */
export interface StackRuntime {
  containersOf(stack: Stack): Promise<StackContainer[]>;
  /** Any container's: the caller checks that it is one of the stack's. */
  logsOf(stack: Stack, containerId: string, tail: number): Promise<string>;
  stop(stack: Stack): Promise<void>;
  start(stack: Stack): Promise<void>;
  restart(stack: Stack): Promise<void>;
  /** Everything: containers, named volumes and its directory. */
  remove(stack: Stack): Promise<void>;
}
