import { spawn } from "child_process";
import { createReadStream, createWriteStream } from "fs";
import { finished, pipeline } from "stream/promises";
import { Client as SSHClient } from "ssh2";

import { shellEscape } from "@/shared/infrastructure/ssh/shell-escape";

import type { Readable, Writable } from "stream";
import type { SSHConnectionOpts } from "@/shared/infrastructure/ssh/ssh-client";

export interface ContainerExecOptsI {
  /** Sent to the command's stdin. */
  inputFile?: string;
  /** Receives the command's stdout. */
  outputFile?: string;
  timeoutMs: number;
}

/** A running `docker exec`, wherever it runs. */
interface ProcessI {
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  /** Null when it did not exit by itself. */
  exitCode: Promise<number | null>;
}

const ERROR_TAIL = 2000;

/** Moves the files, and rejects with stderr unless the command exits with 0. */
const run = async (
  { stdin, stdout, stderr, exitCode }: ProcessI,
  { inputFile, outputFile }: ContainerExecOptsI,
): Promise<void> => {
  let errors = "";
  stderr.on("data", (chunk: Buffer) => {
    errors = (errors + chunk.toString()).slice(-ERROR_TAIL);
  });

  const output = outputFile
    ? pipeline(stdout, createWriteStream(outputFile, { mode: 0o600 }))
    : finished(stdout.resume(), { writable: false });
  // A command that fails stops reading, and that breaks the pipe. The exit
  // code is what tells; a file that cannot be read does so on its own.
  let unreadable: Error | null = null;
  if (inputFile) {
    const file = createReadStream(inputFile);
    file.once("error", (err) => {
      // A broken pipe destroys the file too, with the pipe's error.
      if (err !== stdin.errored) unreadable = err;
    });
    pipeline(file, stdin).catch(() => {});
  } else {
    stdin.on("error", () => {});
    stdin.end();
  }

  const [code, written] = await Promise.all([
    exitCode,
    output.then(
      () => null,
      (err: Error) => err,
    ),
  ]);
  if (unreadable) throw unreadable;
  if (code !== 0) throw new Error(errors.trim() || `Command exited with code ${code}`);
  if (written) throw written;
};

const dockerArgs = (containerId: string, argv: string[], opts: ContainerExecOptsI): string[] => [
  "exec",
  ...(opts.inputFile ? ["-i"] : []),
  containerId,
  ...argv,
];

/** Runs a command in a container of this machine, without a shell in between. */
export const execInLocalContainer = async (
  containerId: string,
  argv: string[],
  opts: ContainerExecOptsI,
): Promise<void> => {
  const child = spawn("docker", dockerArgs(containerId, argv, opts), { stdio: "pipe" });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, opts.timeoutMs);
  const exitCode = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  try {
    await run({ stdin: child.stdin, stdout: child.stdout, stderr: child.stderr, exitCode }, opts);
  } catch (err) {
    throw timedOut ? new Error("The command timed out") : err;
  } finally {
    clearTimeout(timer);
  }
};

/** The same, in a container of the server at the other end. */
export const execInRemoteContainer = (
  ssh: SSHConnectionOpts,
  dockerCommand: string,
  containerId: string,
  argv: string[],
  opts: ContainerExecOptsI,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const client = new SSHClient();
    const settle = (err?: unknown) => {
      clearTimeout(timer);
      client.end();
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => {
      settle(new Error("The command timed out"));
      client.destroy();
    }, opts.timeoutMs);

    client.on("error", settle);
    client.on("close", () => settle(new Error("The SSH connection was lost")));
    client.on("ready", () => {
      const command = [dockerCommand, ...dockerArgs(containerId, argv, opts).map(shellEscape)];
      client.exec(command.join(" "), (err, stream) => {
        if (err) return settle(err);
        const exitCode = new Promise<number | null>((done) =>
          stream.once("close", (code?: number | null) => done(code ?? null)),
        );
        run({ stdin: stream, stdout: stream, stderr: stream.stderr, exitCode }, opts).then(
          () => settle(),
          settle,
        );
      });
    });
    client.connect({ ...ssh, readyTimeout: 10_000 });
  });
