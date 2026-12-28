import { constants } from "node:os";

import { Client as SSHClient } from "ssh2";

export interface SSHConnectionOpts {
  host: string;
  port: number;
  username: string;
  /** Decrypted, in a format ssh2 accepts (OpenSSH, or PKCS#1 for RSA). */
  privateKey: string;
}

export interface SSHExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

const CONNECT_TIMEOUT_MS = 10_000;

export class SshTimeoutError extends Error {
  constructor() {
    super("SSH command timed out");
    this.name = "SshTimeoutError";
  }
}

/** What a shell answers for a command that a signal ended. */
const codeOfSignal = (signal: string): number =>
  128 + (constants.signals[signal as NodeJS.Signals] ?? 0);

/**
 * Runs a command on another machine. It rejects if it is not known how the
 * command ended: too late, or with the connection lost.
 */
export const sshExec = (
  opts: SSHConnectionOpts,
  command: string,
  timeoutMs = 30_000,
): Promise<SSHExecResult> =>
  new Promise((resolve, reject) => {
    const client = new SSHClient();
    const settle = (act: () => void) => {
      clearTimeout(timer);
      client.end();
      act();
    };
    const timer = setTimeout(() => {
      settle(() => reject(new SshTimeoutError()));
      client.destroy();
    }, timeoutMs);
    const lost = () => settle(() => reject(new Error("The SSH connection was lost")));

    client.on("error", (err) => settle(() => reject(err)));
    client.on("close", lost);
    client.on("ready", () => {
      client.exec(command, (err, stream) => {
        if (err) return settle(() => reject(err));
        // Joined at the end: a letter may arrive in two pieces.
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        stream.on("data", (data: Buffer) => stdout.push(data));
        stream.stderr.on("data", (data: Buffer) => stderr.push(data));
        stream.on("close", (code?: number | null, signal?: string) => {
          if (typeof code !== "number" && !signal) return lost();
          const errors = Buffer.concat(stderr).toString();
          settle(() =>
            resolve({
              stdout: Buffer.concat(stdout).toString(),
              stderr: signal ? `${errors}\nKilled by ${signal}` : errors,
              code: signal ? codeOfSignal(signal) : code!,
            }),
          );
        });
      });
    });
    client.connect({ ...opts, readyTimeout: CONNECT_TIMEOUT_MS });
  });

/** Connects and leaves. */
export const sshTestConnection = (
  opts: SSHConnectionOpts,
): Promise<{ success: boolean; error?: string }> =>
  new Promise((resolve) => {
    const client = new SSHClient();
    const settle = (result: { success: boolean; error?: string }) => {
      clearTimeout(timer);
      client.end();
      resolve(result);
    };
    const timer = setTimeout(
      () => settle({ success: false, error: "Connection timed out" }),
      CONNECT_TIMEOUT_MS,
    );
    client.on("ready", () => settle({ success: true }));
    client.on("error", (err) => settle({ success: false, error: err.message }));
    try {
      client.connect({ ...opts, readyTimeout: CONNECT_TIMEOUT_MS });
    } catch (err: any) {
      settle({ success: false, error: err.message });
    }
  });
