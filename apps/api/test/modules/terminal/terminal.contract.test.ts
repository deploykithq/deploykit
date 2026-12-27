import { EventEmitter } from "node:events";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The web terminal, from the events of its socket. Docker and who may open one
 * are faked. Written against the service as it was before it was a module; only
 * the path it is imported from has changed since, and that an event without
 * data is ignored, which used to stop the whole API.
 */

const h = vi.hoisted(() => ({
  user: { role: "operator" } as null | { role: string },
  access: "ok" as string,
  running: true,
  shells: ["/bin/bash"],
  execs: [] as any[],
  resized: [] as unknown[],
  written: [] as string[],
  ended: 0,
  stream: undefined as any,
  fail: undefined as undefined | Error,
  asked: [] as unknown[][],
  beforeStart: undefined as undefined | (() => void),
}));

vi.mock("../../../src/shared/infrastructure/docker/docker-daemon", () => ({
  docker: {
    getContainer: (id: string) => ({
      inspect: async () => {
        if (id === "gone") throw new Error("no such container");
        const Config = { Labels: { "deploykit.service": "app" } };
        return { Id: "full-id", State: { Running: h.running }, Config };
      },
      exec: async (options: any) => {
        const stream: any = new EventEmitter();
        if (options.Cmd[0] === "which") {
          const start = async () => {
            setImmediate(() => {
              if (h.shells.includes(options.Cmd[1]))
                stream.emit("data", Buffer.from(options.Cmd[1]));
              stream.emit("end");
            });
            return stream;
          };
          return { start };
        }
        h.execs.push({ id, ...options });
        if (h.fail) throw h.fail;
        stream.write = (data: string) => {
          if (data === "broken") throw new Error("closed");
          h.written.push(data);
        };
        stream.end = () => h.ended++;
        h.stream = stream;
        return {
          start: async (how: unknown) => {
            expect(how).toEqual({ hijack: true, stdin: true, Tty: true });
            h.beforeStart?.();
            return stream;
          },
          resize: async (size: unknown) => void h.resized.push(size),
        };
      },
    }),
  },
}));
vi.mock("../../../src/modules/accounts/accounts.api", () => ({
  userOfAccessToken: async (token: string) => (token === "good" ? h.user : null),
}));
vi.mock("../../../src/modules/terminal/infrastructure/runtime/terminal-role", () => ({
  terminalAccess: async (...args: unknown[]) => (h.asked.push(args), h.access),
}));

let register: (socket: any) => void;
beforeAll(async () => {
  register = (await import("../../../src/modules/terminal/terminal.module")).registerTerminal;
});

class FakeSocket {
  sent: [string, any][] = [];
  disconnected = false;
  private readonly handlers = new Map<string, (data?: any) => unknown>();
  constructor(readonly id: string) {
    register(this);
  }
  on(event: string, handler: (data?: any) => unknown) {
    this.handlers.set(event, handler);
  }
  emit(event: string, data: any) {
    this.sent.push([event, data]);
  }
  async receive(event: string, data?: any) {
    if (event === "disconnect") this.disconnected = true;
    await this.handlers.get(event)!(data);
  }
  last = () => this.sent.at(-1)!;
}

let socket: FakeSocket;
let count = 0;
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  Object.assign(h, { user: { role: "operator" }, access: "ok", running: true, execs: [] });
  Object.assign(h, { resized: [], written: [], ended: 0, fail: undefined, asked: [] });
  Object.assign(h, { shells: ["/bin/bash"], beforeStart: undefined });
  socket = new FakeSocket(`s${count++}`);
});
afterEach(async () => {
  await socket.receive("disconnect");
  vi.useRealTimers();
});

const start = async (data: object = {}) => {
  await socket.receive("terminal:start", { containerId: "web", token: "good", ...data });
  return socket.last();
};
const open = async () => (await start())[1].sessionId as string;

describe("opening one", () => {
  it("runs the first shell there is, in the container that was checked", async () => {
    const [event, { sessionId, shell }] = await start({ cols: 100, rows: 30 });
    expect([event, shell]).toEqual(["terminal:ready", "/bin/bash"]);
    expect(sessionId).toMatch(/^term_/);
    expect(h.execs).toEqual([
      expect.objectContaining({ id: "full-id", Cmd: ["/bin/bash"], Tty: true, AttachStdin: true }),
    ]);
    expect(h.resized).toEqual([{ h: 30, w: 100 }]);
    expect(h.asked).toEqual([[h.user, { "deploykit.service": "app" }, "full-id"]]);
    h.shells = [];
    expect((await start())[1].shell).toBe("/bin/sh");
  });

  it("needs both roles", async () => {
    for (const refuse of [() => (h.user = { role: "viewer" }), () => (h.user = null)]) {
      refuse();
      expect((await start())[1].error).toMatch(/operator or admin role required/);
    }
    h.user = { role: "operator" };
    h.access = "forbidden";
    expect((await start())[1].error).toMatch(/operator role on this project required/);
    h.access = "not_found";
    const hidden = await start();
    const gone = await start({ containerId: "gone" });
    // Nobody can tell one from the other.
    for (const answer of [hidden, gone]) {
      expect(answer).toEqual([
        "terminal:error",
        expect.objectContaining({ error: "Container not found" }),
      ]);
    }
    expect(h.execs).toEqual([]);
  });

  it("needs a running container, and tells what goes wrong", async () => {
    h.running = false;
    expect((await start())[1].error).toBe("Container is not running");
    h.running = true;
    h.fail = new Error("no room");
    expect((await start())[1].error).toBe("Failed to start terminal: no room");
  });
});

describe("one that is open", () => {
  it("carries what is typed and printed", async () => {
    const sessionId = await open();
    h.stream.emit("data", Buffer.from("hola"));
    expect(socket.last()).toEqual(["terminal:output", { sessionId, data: "hola" }]);
    await socket.receive("terminal:input", { sessionId, data: "ls\n" });
    expect(h.written).toEqual(["ls\n"]);
    await socket.receive("terminal:resize", { sessionId, cols: 5, rows: 6 });
    expect(h.resized.at(-1)).toEqual({ h: 6, w: 5 });
  });

  it("only obeys its own socket", async () => {
    const sessionId = await open();
    const other = new FakeSocket("other");
    await other.receive("terminal:input", { sessionId, data: "x" });
    await other.receive("terminal:resize", { sessionId, cols: 1, rows: 1 });
    await other.receive("terminal:stop", { sessionId });
    await other.receive("disconnect");
    expect([h.written, h.ended, other.sent]).toEqual([[], 0, []]);
    expect(h.resized).toHaveLength(1);
  });

  it("ends when told, when its shell does, or when it breaks", async () => {
    const ends: [string, (sessionId: string) => unknown][] = [
      ["user", (sessionId) => socket.receive("terminal:stop", { sessionId })],
      ["process_exit", () => h.stream.emit("end")],
      ["error", () => h.stream.emit("error", new Error("cut"))],
      [
        "write_error",
        (sessionId) => socket.receive("terminal:input", { sessionId, data: "broken" }),
      ],
    ];
    for (const [reason, end] of ends) {
      const sessionId = await open();
      await end(sessionId);
      expect(socket.last()).toEqual(["terminal:ended", { sessionId, reason }]);
      const sent = socket.sent.length;
      await socket.receive("terminal:input", { sessionId, data: "late" });
      expect(socket.sent).toHaveLength(sent);
    }
    expect(h.ended).toBe(4);
    expect(h.written).toEqual([]);
  });

  it("ends after a while unused, and with its socket", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const sessionId = await open();
    vi.advanceTimersByTime(14 * 60_000);
    await socket.receive("terminal:input", { sessionId, data: "x" });
    vi.advanceTimersByTime(14 * 60_000);
    expect(h.ended).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(h.ended).toBe(1);
    expect(socket.sent.at(-2)![1].data).toContain("inactivity (15 min)");
    expect(socket.last()).toEqual(["terminal:ended", { sessionId, reason: "inactivity" }]);
    await open();
    await socket.receive("disconnect");
    expect(h.ended).toBe(2);
  });
});

it("ignores what is not a request", async () => {
  for (const event of ["start", "input", "resize", "stop"]) {
    for (const data of [undefined, null, "x", {}]) await socket.receive(`terminal:${event}`, data);
  }
  expect(h.execs).toEqual([]);
});

it("leaves no shell behind if its socket goes while it opens", async () => {
  h.beforeStart = () => void socket.receive("disconnect");
  await start();
  expect(h.ended).toBe(1);
});
