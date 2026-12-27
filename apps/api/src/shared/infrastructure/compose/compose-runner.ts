import type { OneOffResultI } from "@/shared/infrastructure/docker/one-off";

export interface StackFilesI {
  stackId: string;
  composeFile: string;
  env: Record<string, string>;
  mounts: Array<{ filePath: string; content: string }>;
}

export interface RunOptsI {
  stackId: string;
  stackName: string;
  onLog?: (line: string) => void;
}

export interface OneOffRunOptsI {
  stackId: string;
  stackName: string;
  serviceName: string;
  command: string;
  timeoutMs: number;
  onLog: (chunk: string) => void;
}

export interface UpOptsI extends RunOptsI {
  forceRecreate?: boolean;
  pull?: boolean;
}

export interface DownOptsI extends RunOptsI {
  removeVolumes?: boolean;
}

export interface ComposeRunnerI {
  /** Materialize docker-compose.yml, .env and any mounted config files. */
  writeStack(files: StackFilesI): Promise<void>;
  up(opts: UpOptsI): Promise<void>;
  stop(opts: RunOptsI): Promise<void>;
  start(opts: RunOptsI): Promise<void>;
  restart(opts: RunOptsI): Promise<void>;
  down(opts: DownOptsI): Promise<void>;
  /**
   * Run a one-off command in a stack service: Compose's own one-off primitive,
   * so env, volumes and networks come from the stack definition. One that takes
   * too long is stopped, and its container removed.
   */
  runOneOff(opts: OneOffRunOptsI): Promise<OneOffResultI>;
  /** Delete the stack directory once nothing references it any more. */
  removeStack(stackId: string): Promise<void>;
  /** Whether the `docker compose` plugin is available. */
  available(): Promise<boolean>;
}
