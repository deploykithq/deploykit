export interface Size {
  columns: number;
  rows: number;
}

export type EndReason = "user" | "inactivity" | "process_exit" | "error" | "write_error";

export interface ShellListener {
  printed(text: string): void;
  ended(reason: "process_exit" | "error"): void;
}

/** A shell running in a container. */
export interface ContainerShell {
  /** Its path in the container. */
  name: string;
  listen(listener: ShellListener): void;
  /** Throws if it is not there any more. */
  write(text: string): void;
  resize(size: Size): Promise<void>;
  close(): void;
}

/** Port: opens shells in containers. */
export interface ContainerShells {
  open(containerId: string, size: Size): Promise<ContainerShell>;
}
