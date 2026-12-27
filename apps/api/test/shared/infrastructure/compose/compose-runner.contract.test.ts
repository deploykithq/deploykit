import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { shellWords, startSshServer } from "../../../support/ssh-server";

import type { FakeSshServer, SshAnswer } from "../../../support/ssh-server";

/**
 * `docker compose` for a stack, on this machine and on another. Written against
 * the runners as they were before they joined `shared/`. Since then, on a remote
 * server a user other than root can write a stack, and a command that takes too
 * long is stopped rather than left alone.
 */

const h = vi.hoisted(() => ({
  spawned: [] as { args: string[]; cwd?: string }[],
  exit: 0 as number | null,
  err: "",
  killed: 0,
}));
vi.mock("child_process", async (orig) => ({
  ...(await orig<typeof import("child_process")>()),
  spawn: (command: string, args: string[], { cwd, shell }: any) => {
    expect([command, shell]).toEqual(["docker", false]);
    h.spawned.push({ args, cwd });
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => (h.killed++, setImmediate(() => child.emit("close", null)));
    if (h.exit !== null || args[0] === "rm") {
      setImmediate(() => {
        child.stdout.emit("data", Buffer.from("printed\n"));
        if (h.err) child.stderr.emit("data", Buffer.from(h.err));
        child.emit("close", h.exit ?? 0);
      });
    }
    return child;
  },
}));

const root = mkdtempSync(join(tmpdir(), "dk-stacks-")).replaceAll("\\", "/");
process.env.COMPOSE_ROOT = root;
const { LocalComposeRunner } =
  await import("../../../../src/shared/infrastructure/compose/local-compose-runner");
const { RemoteComposeRunner } =
  await import("../../../../src/shared/infrastructure/compose/remote-compose-runner");
afterAll(() => rmSync(root, { recursive: true, force: true }));

const stack = { stackId: "id", stackName: "web" };
const dir = `${root}/id`;
const compose = [
  ...["compose", "--project-name", "dk-web", "--file", `${dir}/docker-compose.yml`],
  ...["--env-file", `${dir}/.env`],
];
const COMMANDS: [string, (runner: any) => Promise<unknown>, string[]][] = [
  ["up", (r) => r.up(stack), ["up", "-d", "--remove-orphans"]],
  [
    "up again",
    (r) => r.up({ ...stack, forceRecreate: true, pull: true }),
    ["up", "-d", "--remove-orphans", "--force-recreate", "--pull", "always"],
  ],
  ["stop", (r) => r.stop(stack), ["stop"]],
  ["start", (r) => r.start(stack), ["start"]],
  ["restart", (r) => r.restart(stack), ["restart"]],
  ["down", (r) => r.down(stack), ["down", "--remove-orphans"]],
  [
    "down with its data",
    (r) => r.down({ ...stack, removeVolumes: true }),
    ["down", "--remove-orphans", "--volumes"],
  ],
];
const oneOff = (onLog = (_text: string) => {}, timeoutMs = 5000) => ({
  ...stack,
  serviceName: "app",
  command: `echo "it's" $HOME`,
  timeoutMs,
  onLog,
});
const NAME = expect.stringMatching(/^dk-web-run-[0-9a-f]{12}$/);
const ONE_OFF = [
  "run",
  "--rm",
  "--no-deps",
  "--name",
  NAME,
  "-T",
  "app",
  "/bin/sh",
  "-lc",
  `echo "it's" $HOME`,
];
const files = (values: object = {}) => ({
  stackId: "id",
  composeFile: "services: {}\n",
  env: { A: "1", PASSWORD: "a$b'c" },
  mounts: [{ filePath: "conf/nginx.conf", content: "año '\nEOF\n" }],
  ...values,
});

describe("here", () => {
  const runner = new LocalComposeRunner();
  beforeEach(() => Object.assign(h, { spawned: [], exit: 0, err: "", killed: 0 }));

  it.each(COMMANDS)("%s", async (_name, act, extra) => {
    await act(runner);
    expect(h.spawned).toEqual([{ args: [...compose, ...extra], cwd: dir }]);
  });

  it("tells what is printed, and why it fails", async () => {
    const seen: string[] = [];
    h.err = "no space\n";
    await runner.up({ ...stack, onLog: (text) => seen.push(text) });
    expect(seen).toEqual(["printed\n", "no space\n"]);
    h.exit = 1;
    await expect(runner.up(stack)).rejects.toThrow(/up -d --remove-orphans exited 1: no space$/);
    expect(await runner.available()).toBe(false);
  });

  it("runs a command, whose failure is a result", async () => {
    const seen: string[] = [];
    h.exit = 7;
    const result = await runner.runOneOff(oneOff((text) => seen.push(text)));
    expect(result).toEqual({ exitCode: 7, containerId: null, timedOut: false });
    expect(seen).toEqual(["printed\n"]);
    expect(h.spawned[0]!.args).toEqual([...compose, ...ONE_OFF]);
    h.exit = null;
    expect(await runner.runOneOff(oneOff(undefined, 20))).toMatchObject({ timedOut: true });
    expect(h.killed).toBe(1);
    // Killing the client does not stop the container.
    const [, timedOut, removal] = h.spawned.map(({ args }) => args);
    expect(removal).toEqual(["rm", "-f", timedOut![timedOut!.indexOf("--name") + 1]]);
  });

  it("writes a stack, and deletes it", async () => {
    await runner.writeStack(files());
    const read = (path: string) => readFileSync(`${dir}/${path}`, "utf8");
    expect(read("docker-compose.yml")).toBe("services: {}\n");
    // Compose would take a single `$` for a variable.
    expect(read(".env")).toBe("A=1\nPASSWORD=a$$b'c");
    expect(read("conf/nginx.conf")).toBe("año '\nEOF\n");
    await runner.removeStack("id");
    expect(existsSync(dir)).toBe(false);
  });

  it("writes nothing outside its directory, nor half a variable", async () => {
    const mounts = [{ filePath: "../other/x", content: "" }];
    await expect(runner.writeStack(files({ mounts }))).rejects.toThrow(/escapes the stack/);
    await expect(runner.writeStack(files({ env: { A: "1\n2" } }))).rejects.toThrow(/line break/);
  });
});

describe("on another machine", () => {
  let server: FakeSshServer;
  let answer: SshAnswer;
  const connect = async (username = "root") => {
    server = await startSshServer(() => answer, username);
    return new RemoteComposeRunner(server.connection);
  };
  beforeEach(() => void (answer = { code: 0, out: ["printed\n"] }));
  afterEach(() => server.close());
  const words = () => server.commands.map(shellWords);

  it.each(COMMANDS)("%s", async (_name, act, extra) => {
    await act(await connect());
    expect(words()).toEqual([["cd", dir, "&&", "docker", ...compose, ...extra]]);
  });

  it("asks for permission unless it is root", async () => {
    const runner = await connect("ana");
    await runner.stop(stack);
    expect(await runner.available()).toBe(true);
    await runner.removeStack("id");
    expect(words()).toEqual([
      ["cd", dir, "&&", "sudo", "docker", ...compose, "stop"],
      ["sudo", "docker", "compose", "version"],
      ["sudo", "rm", "-rf", dir],
    ]);
  });

  it("tells what is printed, and why it fails", async () => {
    const runner = await connect();
    const seen: string[] = [];
    answer = { code: 0, out: ["a\n\nb\n"], err: "c" };
    await runner.up({ ...stack, onLog: (text) => seen.push(text) });
    expect(seen).toEqual(["a\n", "b\n", "c\n"]);
    answer = { code: 1, err: "no space\n" };
    await expect(runner.up(stack)).rejects.toThrow("no space");
    expect(await runner.available()).toBe(false);
  });

  it("runs a command, whose failure is a result", async () => {
    const runner = await connect("ana");
    const seen: string[] = [];
    answer = { code: 7, out: ["a"], err: "b" };
    const result = await runner.runOneOff(oneOff((text) => seen.push(text)));
    expect(result).toEqual({ exitCode: 7, containerId: null, timedOut: false });
    expect(seen).toEqual(["ab"]);
    expect(words()[0]).toEqual(["cd", dir, "&&", "sudo", "docker", ...compose, ...ONE_OFF]);
    answer = { hangs: true };
    void setTimeout(() => (answer = { code: 0 }), 200);
    expect(await runner.runOneOff(oneOff(undefined, 300))).toMatchObject({ timedOut: true });
    const [, timedOut, removal] = words();
    const name = timedOut![timedOut!.indexOf("--name") + 1];
    expect(removal).toEqual(["sudo", "docker", "rm", "-f", name]);
    // Within double quotes too, `$HOME` is for the shell of the container.
    expect(server.commands[0]).toContain(`-lc 'echo "it'"'"'s" $HOME'`);
  });

  it.each(["root", "ana"])("writes a stack whatever is in its files, as %s", async (user) => {
    const runner = await connect(user);
    await runner.writeStack(files());
    // The directory belongs to root, so everything in it is written as root.
    const [sudo, sh, flag, asRoot] = words()[0]!;
    if (user !== "root") expect([sudo, sh, flag]).toEqual(["sudo", "sh", "-c"]);
    const script = user === "root" ? server.commands[0]! : asRoot!;
    const written = Object.fromEntries(
      script.split(" && ").flatMap((command) => {
        const [printf, , content, , , , , path] = shellWords(command);
        if (printf !== "printf") return [];
        return [[path!.replace(`${dir}/`, ""), Buffer.from(content!, "base64").toString()]];
      }),
    );
    expect(written).toEqual({
      "docker-compose.yml": "services: {}\n",
      ".env": "A=1\nPASSWORD=a$$b'c",
      "conf/nginx.conf": "año '\nEOF\n",
    });
    expect(script).toMatch(/chmod 600 \S+\.env/);
    const mounts = [{ filePath: "../other/x", content: "" }];
    await expect(runner.writeStack(files({ mounts }))).rejects.toThrow(/escapes the stack/);
    expect(server.commands).toHaveLength(1);
  });
});
