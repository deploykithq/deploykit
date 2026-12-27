import type { DeployMode } from "./stack-deployments";
import type { StackDomain } from "./stack-domain";
import type { Stack } from "./stack.entity";

export interface StackContainer {
  id: string;
  name: string;
  state: string;
}

export interface StackLaunch {
  domains: StackDomain[];
  environment: Record<string, string>;
  mode: DeployMode;
}

/** Port: a stack's containers, on whichever server they run. */
export interface StackRuntime {
  containersOf(stack: Stack): Promise<StackContainer[]>;
  /** Any container's: the caller checks that it is one of the stack's. */
  logsOf(stack: Stack, containerId: string, tail: number): Promise<string>;
  /**
   * Writes its files where Compose reads them, with the labels it is found and
   * routed by, and starts it. Rejects with why it could not.
   */
  deploy(stack: Stack, launch: StackLaunch, print: (text: string) => void): Promise<void>;
  stop(stack: Stack): Promise<void>;
  start(stack: Stack): Promise<void>;
  restart(stack: Stack): Promise<void>;
  /** Everything: containers, named volumes and its directory. */
  remove(stack: Stack): Promise<void>;
}
