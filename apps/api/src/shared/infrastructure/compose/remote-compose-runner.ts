import path from "path";

import { shellEscape } from "@/shared/infrastructure/ssh/shell-escape";
import { sshExec, SshTimeoutError } from "@/shared/infrastructure/ssh/ssh-client";
import {
  assertContainedPath,
  composeProjectName,
  oneOffName,
  serializeEnvFile,
  stackDir,
} from "./stack-files";

import type {
  ComposeRunnerI,
  DownOptsI,
  OneOffRunOptsI,
  RunOptsI,
  StackFilesI,
  UpOptsI,
} from "./compose-runner";
import type { OneOffResultI } from "@/shared/infrastructure/docker/one-off";
import type { SSHConnectionOpts } from "@/shared/infrastructure/ssh/ssh-client";

/** `docker compose` on another machine, over SSH. */
export class RemoteComposeRunner implements ComposeRunnerI {
  private ssh: SSHConnectionOpts;
  private sudo: string;

  constructor(ssh: SSHConnectionOpts) {
    this.ssh = ssh;
    this.sudo = ssh.username !== "root" ? "sudo " : "";
  }

  private async exec(
    cmd: string,
    timeoutMs: number,
    onLog?: (line: string) => void,
  ): Promise<void> {
    const result = await sshExec(this.ssh, cmd, timeoutMs);
    if (onLog) {
      for (const line of `${result.stdout}\n${result.stderr}`.split("\n")) {
        if (line.trim()) onLog(`${line}\n`);
      }
    }
    if (result.code !== 0) {
      throw new Error(result.stderr?.trim() || result.stdout?.trim() || "Command failed");
    }
  }

  /**
   * Write a file over SSH via base64.
   *
   * A heredoc would be shorter but breaks the moment the content contains the
   * delimiter, and Compose files and config blobs are exactly the kind of text
   * that eventually does.
   */
  private writeRemoteFile(remotePath: string, content: string): string {
    const b64 = Buffer.from(content, "utf8").toString("base64");
    return `printf %s ${shellEscape(b64)} | base64 -d > ${shellEscape(remotePath)}`;
  }

  private composeCmd(opts: RunOptsI, extra: string): string {
    const dir = stackDir(opts.stackId);
    return (
      `cd ${shellEscape(dir)} && ${this.sudo}docker compose ` +
      `--project-name ${shellEscape(composeProjectName(opts.stackName))} ` +
      `--file ${shellEscape(`${dir}/docker-compose.yml`)} ` +
      `--env-file ${shellEscape(`${dir}/.env`)} ${extra}`
    );
  }

  async available(): Promise<boolean> {
    try {
      await this.exec(`${this.sudo}docker compose version`, 20_000);
      return true;
    } catch {
      return false;
    }
  }

  async writeStack(files: StackFilesI): Promise<void> {
    const dir = stackDir(files.stackId);
    const cmds = [
      `mkdir -p ${shellEscape(dir)}`,
      this.writeRemoteFile(`${dir}/docker-compose.yml`, files.composeFile),
      this.writeRemoteFile(`${dir}/.env`, serializeEnvFile(files.env)),
      `chmod 600 ${shellEscape(`${dir}/.env`)}`,
    ];

    for (const mount of files.mounts) {
      const target = assertContainedPath(files.stackId, mount.filePath);
      cmds.push(`mkdir -p ${shellEscape(path.posix.dirname(target))}`);
      cmds.push(this.writeRemoteFile(target, mount.content));
    }

    // As root from beginning to end: the directory is, so others cannot write in it.
    const script = cmds.join(" && ");
    await this.exec(this.sudo ? `${this.sudo}sh -c ${shellEscape(script)}` : script, 120_000);
  }

  up(opts: UpOptsI) {
    let extra = "up -d --remove-orphans";
    if (opts.forceRecreate) extra += " --force-recreate";
    if (opts.pull) extra += " --pull always";
    return this.exec(this.composeCmd(opts, extra), 20 * 60_000, opts.onLog);
  }

  stop(opts: RunOptsI) {
    return this.exec(this.composeCmd(opts, "stop"), 5 * 60_000, opts.onLog);
  }

  start(opts: RunOptsI) {
    return this.exec(this.composeCmd(opts, "start"), 5 * 60_000, opts.onLog);
  }

  restart(opts: RunOptsI) {
    return this.exec(this.composeCmd(opts, "restart"), 10 * 60_000, opts.onLog);
  }

  down(opts: DownOptsI) {
    const extra = `down --remove-orphans${opts.removeVolumes ? " --volumes" : ""}`;
    return this.exec(this.composeCmd(opts, extra), 10 * 60_000, opts.onLog);
  }

  async runOneOff(opts: OneOffRunOptsI): Promise<OneOffResultI> {
    const name = oneOffName(opts.stackName);
    const cmd = this.composeCmd(
      { stackId: opts.stackId, stackName: opts.stackName },
      `run --rm --no-deps --name ${name} -T ${shellEscape(opts.serviceName)} /bin/sh -lc ${shellEscape(opts.command)}`,
    );

    try {
      const result = await sshExec(this.ssh, cmd, opts.timeoutMs);
      const combined = `${result.stdout}${result.stderr}`;
      if (combined) opts.onLog(combined);
      return { exitCode: result.code, containerId: null, timedOut: false };
    } catch (err) {
      if (err instanceof SshTimeoutError) {
        // Hanging up stops nothing there: the command goes on by itself.
        await this.exec(`${this.sudo}docker rm -f -v ${name}`, 60_000).catch(() => {});
        return { exitCode: -1, containerId: null, timedOut: true };
      }
      throw err;
    }
  }

  async removeStack(stackId: string): Promise<void> {
    await this.exec(`${this.sudo}rm -rf ${shellEscape(stackDir(stackId))}`, 60_000);
  }
}
