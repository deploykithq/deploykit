import { afterEach, expect, it } from "vitest";

import { sshExec } from "../../../../src/shared/infrastructure/ssh/ssh-client";
import { startSshServer } from "../../../support/ssh-server";

import type { FakeSshServer, SshAnswer } from "../../../support/ssh-server";

/**
 * A command over SSH, against a real server. Written against the client as it
 * was before it joined `shared/`. Since then one that was cut short is not
 * taken for one that worked, nor are letters split in two.
 */

let server: FakeSshServer;
afterEach(() => server?.close());

const run = async (answer: SshAnswer, timeoutMs?: number) => {
  server = await startSshServer(() => answer);
  return sshExec(server.connection, "do it", timeoutMs);
};

it("returns what a command prints and how it exits", async () => {
  expect(await run({ out: ["a", "b"], err: "c", code: 3 })).toEqual({
    stdout: "ab",
    stderr: "c",
    code: 3,
  });
  expect(server.commands).toEqual(["do it"]);
});

it("rejects if it takes too long, or nobody lets it in", async () => {
  await expect(run({ hangs: true }, 300)).rejects.toThrow("SSH command timed out");
  const stranger = { ...server.connection, username: "other" };
  await expect(sshExec(stranger, "x")).rejects.toThrow(/authentication methods failed/);
});

it("does not take one that was cut short for one that worked", async () => {
  await expect(run({ out: ["half"] })).rejects.toThrow("The SSH connection was lost");
  await server.close();
  const killed = await run({ signal: "KILL" });
  expect(killed.code).not.toBe(0);
  expect(killed.stderr).toContain("SIGKILL");
});

it("does not break letters that arrive in two pieces", async () => {
  const bytes = Buffer.from("año");
  expect((await run({ out: [bytes.subarray(0, 2), bytes.subarray(2)], code: 0 })).stdout).toBe(
    "año",
  );
});
