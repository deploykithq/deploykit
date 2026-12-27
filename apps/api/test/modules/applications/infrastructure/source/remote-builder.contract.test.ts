import { afterEach, beforeEach, expect, it } from "vitest";

import { RemoteBuilder } from "../../../../../src/modules/applications/infrastructure/source/remote-builder";
import { RemoteShell } from "../../../../../src/shared/infrastructure/ssh/remote-shell";
import { shellWords, startSshServer } from "../../../../support/ssh-server";

import type { FakeSshServer, SshAnswer } from "../../../../support/ssh-server";

/**
 * Cloning and building on a remote server. Written against the methods as they
 * were before they joined the module. Since then Git is installed only where it
 * is missing, and an environment that could not be written stops the build.
 */

let server: FakeSshServer;
let answers: Record<string, SshAnswer>;
const connect = async (username = "root") => {
  server = await startSshServer((command) => {
    const key = Object.keys(answers).find((piece) => command.includes(piece));
    return key ? answers[key]! : { code: 0 };
  }, username);
  return new RemoteBuilder(new RemoteShell(server.connection));
};
beforeEach(() => void (answers = {}));
afterEach(() => server.close());
const clone = { url: "https://git.io/a/b.git", branch: "feat/x", destPath: "/tmp/b" };

it("clones one branch, on a clean directory", async () => {
  const builder = await connect("ana");
  let log = "";
  await builder.gitClone({ ...clone, onLog: (text: string) => void (log += text) });
  expect(server.commands[0]).toMatch(/^command -v git .*sudo apt-get install/);
  expect(server.commands[1]).toBe("rm -rf '/tmp/b'");
  expect(shellWords(server.commands[2]!)).toEqual([
    "git",
    "clone",
    "--depth",
    "1",
    "--branch",
    "feat/x",
    clone.url,
    "/tmp/b",
    "2>&1",
  ]);
  expect(log).toBe("Cloned https://git.io/a/b.git (branch: feat/x)\n");
});

it("keeps the token out of the arguments, and deletes it", async () => {
  await (await connect()).gitClone({ ...clone, token: "t/k" });
  const command = server.commands[2]!;
  // Only for the token: what is cloned is for the image, and any user there.
  expect(command).toMatch(/^\(umask 077 && printf [^)]*\) && git /);
  expect(command).toContain("https://x-access-token:t%2Fk@git.io");
  const git = command.slice(command.indexOf("git -c"));
  expect(git).not.toContain("t%2Fk");
  expect(git).toContain("credential.helper=");
  expect(git).toMatch(/; __code=\$\?; rm -f '\/tmp\/dk-clone-[^']+'; exit \$__code$/);
  await server.close();
  // Who clones by SSH uses the key of the server.
  await (await connect()).gitClone({ ...clone, url: "git@git.io:a/b.git", token: "tk" });
  expect(server.commands[2]).not.toContain("tk");
});

it("says why it cannot clone, and takes no branch for a command", async () => {
  answers = { "git clone": { code: 128, out: ["not found"] } };
  const builder = await connect();
  await expect(builder.gitClone(clone)).rejects.toThrow("Git clone failed: not found");
  await expect(builder.gitClone({ ...clone, branch: "a;ls" })).rejects.toThrow("Invalid git ref");
});

it("tells the commit, with its whole hash", async () => {
  answers = {
    "rev-parse": { code: 0, out: ["a".repeat(40) + "\n"] },
    "git log": { code: 0, out: ["año\n"] },
  };
  expect(await (await connect()).gitGetCommitInfo("/tmp/b")).toEqual({
    hash: "a".repeat(40),
    message: "año",
  });
});

it("builds with only the arguments it is given", async () => {
  answers = { "docker build": { code: 0, out: ["Step 1\n\nStep 2\n"], err: "warn" } };
  const builder = await connect("ana");
  let log = "";
  const print = (text: string) => void (log += text);
  await builder.buildImage("/tmp/b", "deploykit/a:1", "D/f", print, { A: "it's $x" });
  expect(server.commands[0]).toMatch(/^sudo docker rmi -f 'deploykit\/a:1'/);
  expect(shellWords(server.commands[1]!)).toEqual([
    ...["cd", "/tmp/b", "&&", "sudo", "docker", "build", "-t", "deploykit/a:1", "-f", "D/f"],
    ...["--build-arg", "A=it's $x", "."],
  ]);
  expect(log).toBe("Step 1\nStep 2\nwarn\n");
  answers = { "docker build": { code: 1, err: "no space" } };
  await expect(builder.buildImage("/tmp/b", "i", "D", print)).rejects.toThrow(
    "Build failed: no space",
  );
});

it("writes the environment, or does not go on", async () => {
  const builder = await connect();
  await builder.writeEnvFile("/tmp/b", { A: "it's", B: "$x" });
  expect(shellWords(server.commands[0]!)).toEqual([
    "printf",
    "%s",
    "A=it's\nB=$x",
    ">",
    "/tmp/b/.env",
  ]);
  answers = { printf: { code: 1, err: "read-only" } };
  await expect(builder.writeEnvFile("/tmp/b", { A: "1" })).rejects.toThrow("read-only");
  await builder.cleanup("/tmp/b");
  expect(server.commands.at(-1)).toBe("rm -rf '/tmp/b'");
});
