import { PassThrough } from "node:stream";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { LocalDocker } from "@/shared/infrastructure/docker/local-docker";

/** Docker's own API, with the containers and images it has. */
const h = vi.hoisted(() => ({
  containers: [] as { Id: string; Names: string[]; State: string }[],
  images: new Set<string>(),
  /** What it was asked to do, in order. */
  done: [] as string[],
  created: [] as any[],
  startFails: undefined as Error | undefined,
  wait: undefined as undefined | (() => Promise<{ StatusCode: number }>),
  stream: undefined as any,
}));
vi.mock("@/shared/infrastructure/docker/docker-daemon", () => ({
  ensureNetwork: async (name: string) => void h.done.push(`network ${name}`),
  connectToNetwork: async (id: string, name: string) => void h.done.push(`connect ${id} ${name}`),
  docker: {
    getContainer: (id: string) => ({
      stop: async () => void h.done.push(`stop ${id}`),
      remove: async ({ v }: any) => void h.done.push(`remove ${id}${v ? " and volumes" : ""}`),
      start: async () => void h.done.push(`start ${id}`),
      inspect: async () => ({
        Config: { Image: "i", Env: ["A=1"], Labels: { l: "1" } },
        HostConfig: { Binds: ["v:/v"], PortBindings: { "80/tcp": [] }, NanoCpus: 5 },
      }),
    }),
    getImage: (name: string) => ({
      inspect: async () => {
        if (!h.images.has(name)) throw new Error("no such image");
        return { Config: { Volumes: { "/data": {} } } };
      },
    }),
    pull: (name: string, done: any) => {
      h.done.push(`pull ${name}`);
      done(null, {});
    },
    modem: {
      followProgress: (_: unknown, done: any) => done(null),
      demuxStream: (_: unknown, out: PassThrough) => out.write("printed"),
    },
    listContainers: async () => h.containers,
    createContainer: async (options: any) => {
      h.created.push(options);
      const id = `new-${options.name}`;
      h.done.push(`create ${options.name}`);
      return {
        id,
        attach: async () => new PassThrough(),
        start: async () => {
          if (h.startFails) throw h.startFails;
          h.done.push(`start ${id}`);
        },
        wait: () => h.wait!(),
        kill: async () => void h.done.push(`kill ${id}`),
        remove: async ({ v }: any) => void h.done.push(`remove ${id}${v ? " and volumes" : ""}`),
      };
    },
  },
}));

const docker = new LocalDocker();
beforeEach(() => {
  Object.assign(h, { containers: [], done: [], created: [], startFails: undefined });
  h.images = new Set(["i"]);
  // What it printed arrives first.
  h.wait = () => new Promise((done) => setTimeout(done, 5, { StatusCode: 3 }));
});
const running = (...names: string[]) =>
  (h.containers = names.map((name) => ({ Id: name, Names: [`/${name}`], State: "running" })));

it("starts a container with what it is asked for", async () => {
  await docker.createAndStart({
    name: "a",
    image: "i",
    ports: [{ host: 53, container: 54, protocol: "udp" }],
    volumes: ["v:/v"],
    networkName: "n",
    cpuMillicores: 500,
    memoryMb: 1,
  });
  expect(h.done).toEqual([
    ...["network n", "stop a", "remove a", "create a", "connect new-a n", "start new-a"],
  ]);
  expect(h.created[0]).toMatchObject({
    Image: "i",
    ExposedPorts: { "54/udp": {} },
    HostConfig: {
      PortBindings: { "54/udp": [{ HostPort: "53" }] },
      Binds: ["v:/v"],
      RestartPolicy: { Name: "unless-stopped" },
      NanoCpus: 500_000_000,
      Memory: 1048576,
      MemorySwap: 1048576,
    },
  });
});

describe("an application", () => {
  const app = {
    name: "dk-web",
    image: "i",
    env: [],
    port: 80,
    domains: [{ domain: "a.io", https: false, port: 80 }],
    labels: { "deploykit.service": "id" },
  };

  it("replaces every container it had with its replicas", async () => {
    running("dk-web", "dk-web-r1", "dk-web-r2");
    expect(await docker.deployApp({ ...app, replicas: 2 })).toBe("new-dk-web");
    expect(h.done.indexOf("remove dk-web-r2")).toBeLessThan(h.done.indexOf("create dk-web"));
    expect(h.created.map(({ name }) => name)).toEqual(["dk-web", "dk-web-r1"]);
    expect(h.created[0].Labels).toEqual(h.created[1].Labels);
    expect(h.created[0].Labels["traefik.http.routers.dk-web.rule"]).toBe("Host(`a.io`)");
  });

  it("goes on running if the new image cannot be had", async () => {
    running("dk-web");
    const deploy = docker.deployApp({ ...app, image: "deploykit/web:1", skipPull: true });
    await expect(deploy).rejects.toThrow("The image deploykit/web:1 is not on this server");
    expect(h.done).toEqual([]);
    await docker.deployApp({ ...app, image: "other" });
    expect(h.done[0]).toBe("pull other");
  });

  it("gets more replicas like the first one, and loses the last ones", async () => {
    running("dk-web");
    expect(await docker.scaleService("id", 3)).toBe(3);
    expect(h.created.map(({ name }) => name)).toEqual(["dk-web-r1", "dk-web-r2"]);
    expect(h.created[0]).toMatchObject({ Env: ["A=1"], HostConfig: { Binds: ["v:/v"] } });
    // Only one container can have a port of the machine.
    expect(h.created[0].HostConfig.PortBindings).toBeUndefined();

    running("dk-web", "dk-web-r1", "dk-web-r2");
    h.done = [];
    await docker.scaleService("id", 1);
    expect(h.done).toEqual([
      "stop dk-web-r2",
      "remove dk-web-r2",
      "stop dk-web-r1",
      "remove dk-web-r1",
    ]);
    running();
    expect(await docker.scaleService("id", 2)).toBe(0);
  });
});

describe("a one-off command", () => {
  const spec = {
    image: "i",
    name: "one",
    cmd: ["true"],
    env: ["A=1"],
    labels: {},
    networkName: "n",
    timeoutMs: 1000,
  };

  it("ends as the command does, and its container is gone", async () => {
    let printed = "";
    const result = await docker.runOneOff(spec, (text) => (printed += text));
    expect(result).toEqual({ exitCode: 3, containerId: "new-one", timedOut: false });
    expect(printed).toBe("printed");
    expect(h.done.at(-1)).toBe("remove new-one and volumes");
    expect(h.created[0].HostConfig).toMatchObject({ RestartPolicy: { Name: "no" } });
    expect(h.created[0].HostConfig.PortBindings).toBeUndefined();
  });

  it("is killed when its time is up", async () => {
    h.wait = async () => {
      await vi.waitFor(() => expect(h.done).toContain("kill new-one"));
      return { StatusCode: 137 };
    };
    expect(await docker.runOneOff({ ...spec, timeoutMs: 10 }, () => {})).toMatchObject({
      timedOut: true,
    });
  });

  it("left behind is removed with its volumes; any other container keeps them", async () => {
    await docker.removeOneOff("one");
    await docker.stopAndRemove("db");
    expect(h.done).toEqual(["stop one", "remove one and volumes", "stop db", "remove db"]);
  });

  it("explains that the image has no shell, and leaves nothing", async () => {
    h.startFails = new Error("OCI runtime create failed");
    await expect(docker.runOneOff(spec, () => {})).rejects.toThrow("no /bin/sh");
    expect(h.done.at(-1)).toBe("remove new-one and volumes");
  });
});
