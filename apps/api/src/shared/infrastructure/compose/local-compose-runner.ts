import { spawn } from "child_process";
import { chmod, mkdir, rm, writeFile } from "fs/promises";
import path from "path";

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

/** Run a command, streaming both streams to `onLog`. Never uses a shell. */
const run = (
  command: string,
  args: string[],
  opts: { cwd?: string; onLog?: (line: string) => void; timeoutMs?: number },
): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      shell: false,
      windowsHide: true,
    });

    let stderrTail = "";
    const forward = (chunk: Buffer) => opts.onLog?.(chunk.toString());

    child.stdout.on("data", forward);
    child.stderr.on("data", (chunk: Buffer) => {
      // Compose reports progress on stderr, so this is not necessarily an
      // error — keep the tail only to build a useful failure message.
      stderrTail = (stderrTail + chunk.toString()).slice(-8_000);
      forward(chunk);
    });

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error(`docker ${args.join(" ")} timed out`));
        }, opts.timeoutMs)
      : undefined;

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) return resolve();
      reject(
        new Error(
          `docker ${args.join(" ")} exited ${code}` +
            (stderrTail.trim() ? `: ${stderrTail.trim()}` : ""),
        ),
      );
    });
  });

/**
 * Like `run`, but resolves with the exit code instead of rejecting on a
 * non-zero one — a failed user command is data, not an exception.
 */
const runCapture = (
  command: string,
  args: string[],
  opts: { cwd?: string; onLog?: (line: string) => void; timeoutMs: number; onTimeout: () => void },
): Promise<{ code: number; timedOut: boolean }> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: opts.cwd,
      shell: false,
      windowsHide: true,
    });

    let timedOut = false;
    const forward = (chunk: Buffer) => opts.onLog?.(chunk.toString());
    child.stdout.on("data", forward);
    child.stderr.on("data", forward);

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      opts.onTimeout();
    }, opts.timeoutMs);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, timedOut });
    });
  });

/** `docker compose` on this machine. */
export class LocalComposeRunner implements ComposeRunnerI {
  private composeArgs(opts: RunOptsI, extra: string[]): string[] {
    const dir = stackDir(opts.stackId);
    return [
      "compose",
      "--project-name",
      composeProjectName(opts.stackName),
      "--file",
      path.posix.join(dir, "docker-compose.yml"),
      "--env-file",
      path.posix.join(dir, ".env"),
      ...extra,
    ];
  }

  private exec(opts: RunOptsI, extra: string[], timeoutMs: number) {
    return run("docker", this.composeArgs(opts, extra), {
      cwd: stackDir(opts.stackId),
      onLog: opts.onLog,
      timeoutMs,
    });
  }

  async available(): Promise<boolean> {
    try {
      await run("docker", ["compose", "version"], { timeoutMs: 15_000 });
      return true;
    } catch {
      return false;
    }
  }

  async writeStack(files: StackFilesI): Promise<void> {
    const dir = stackDir(files.stackId);
    await mkdir(dir, { recursive: true });

    await writeFile(path.posix.join(dir, "docker-compose.yml"), files.composeFile, "utf8");

    const envPath = path.posix.join(dir, ".env");
    await writeFile(envPath, serializeEnvFile(files.env), "utf8");
    // The .env holds every generated credential in the clear — it has to, for
    // Compose to read it — so at least keep it off other accounts on the host.
    await chmod(envPath, 0o600).catch(() => {});

    for (const mount of files.mounts) {
      const target = assertContainedPath(files.stackId, mount.filePath);
      await mkdir(path.posix.dirname(target), { recursive: true });
      await writeFile(target, mount.content, "utf8");
    }
  }

  up(opts: UpOptsI) {
    const extra = ["up", "-d", "--remove-orphans"];
    if (opts.forceRecreate) extra.push("--force-recreate");
    if (opts.pull) extra.push("--pull", "always");
    return this.exec(opts, extra, 20 * 60_000);
  }

  stop(opts: RunOptsI) {
    return this.exec(opts, ["stop"], 5 * 60_000);
  }

  start(opts: RunOptsI) {
    return this.exec(opts, ["start"], 5 * 60_000);
  }

  restart(opts: RunOptsI) {
    return this.exec(opts, ["restart"], 10 * 60_000);
  }

  down(opts: DownOptsI) {
    const extra = ["down", "--remove-orphans"];
    if (opts.removeVolumes) extra.push("--volumes");
    return this.exec(opts, extra, 10 * 60_000);
  }

  async runOneOff(opts: OneOffRunOptsI): Promise<OneOffResultI> {
    const name = oneOffName(opts.stackName);
    // -T disables TTY allocation: there is no terminal here, and without it
    // Compose fails with "the input device is not a TTY".
    // --no-deps keeps the run from starting the rest of the stack; a deployed
    // stack already has its database up.
    const args = this.composeArgs({ stackId: opts.stackId, stackName: opts.stackName }, [
      "run",
      "--rm",
      "--no-deps",
      "--name",
      name,
      "-T",
      opts.serviceName,
      "/bin/sh",
      "-lc",
      opts.command,
    ]);
    let removal: Promise<void> | undefined;
    const { code, timedOut } = await runCapture("docker", args, {
      cwd: stackDir(opts.stackId),
      onLog: opts.onLog,
      timeoutMs: opts.timeoutMs,
      // Killing the Compose client does not stop the command. At once, as the
      // client may not be gone until its container is.
      onTimeout: () => {
        removal = run("docker", ["rm", "-f", "-v", name], { timeoutMs: 60_000 }).catch(() => {});
      },
    });
    await removal;
    return { exitCode: code, containerId: null, timedOut };
  }

  async removeStack(stackId: string): Promise<void> {
    await rm(stackDir(stackId), { recursive: true, force: true });
  }
}

export const localComposeRunner = new LocalComposeRunner();
