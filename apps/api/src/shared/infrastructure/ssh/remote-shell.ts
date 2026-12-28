import { sshExec } from "./ssh-client";

import type { SSHConnectionOpts, SSHExecResult } from "./ssh-client";

/** Runs commands on another machine, as root when it is Docker's turn. */
export class RemoteShell {
  /** Before what only root may do. */
  readonly sudo: string;

  constructor(readonly connection: SSHConnectionOpts) {
    this.sudo = connection.username === "root" ? "" : "sudo ";
  }

  get host(): string {
    return this.connection.host;
  }

  /** What takes long, such as a build, needs a time of its own. */
  run(command: string, timeoutMs = 60_000): Promise<SSHExecResult> {
    return sshExec(this.connection, command, timeoutMs);
  }

  /** `args` go through a shell: what a user wrote has to be escaped. */
  docker(args: string, timeoutMs?: number): Promise<SSHExecResult> {
    return this.run(`${this.sudo}docker ${args}`, timeoutMs);
  }
}
