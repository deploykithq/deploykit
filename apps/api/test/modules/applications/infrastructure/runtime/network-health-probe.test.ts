import { createServer } from "node:http";

import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { networkHealthProbe as probe } from "../../../../../src/modules/applications/infrastructure/runtime/network-health-probe";

import type { AddressInfo } from "node:net";

const h = vi.hoisted(() => ({
  isContainer: true,
  networks: {} as Record<string, { IPAddress: string }>,
  remote: undefined as undefined | { host: string; connectTo: (...args: any[]) => Promise<void> },
}));

vi.mock("fs", async (orig) => ({
  ...(await orig<typeof import("fs")>()),
  existsSync: (path: string) => path === "/.dockerenv" && h.isContainer,
}));
vi.mock("../../../../../src/shared/infrastructure/docker/docker-daemon", () => ({
  docker: {
    getContainer: () => ({ inspect: async () => ({ NetworkSettings: { Networks: h.networks } }) }),
  },
}));
vi.mock("../../../../../src/shared/infrastructure/docker/docker-for-server", () => ({
  getDockerForServer: async () => ({ docker: h.remote, isRemote: Boolean(h.remote) }),
}));

const server = createServer((req, res) => {
  res.statusCode = req.url === "/up" ? 204 : 302;
  res.setHeader("location", "/elsewhere");
  res.end();
});
let port: number;
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());
beforeEach(() => {
  h.isContainer = true;
  h.networks = { "deploykit-network": { IPAddress: "127.0.0.1" } };
  h.remote = undefined;
});

const container = (values: object = {}) => ({
  serverId: null,
  containerId: "c",
  port,
  isPublished: false,
  ...values,
});

it("asks a container at its own address, published or not", async () => {
  for (const isPublished of [true, false]) {
    expect(await probe.requestContainer(container({ isPublished }), "/up", 1000)).toBe(204);
    await probe.connect(container({ isPublished }), 1000);
  }
  // Following it could end anywhere.
  expect(await probe.requestContainer(container(), "/", 1000)).toBe(302);
  h.networks = {};
  // Not `localhost`, which would be the API answering for it.
  await expect(probe.connect(container({ isPublished: true }), 1000)).rejects.toThrow(
    "The container is not running",
  );
});

it("uses what is published when the API is not in a container", async () => {
  h.isContainer = false;
  h.networks = {};
  expect(await probe.requestContainer(container({ isPublished: true }), "/up", 1000)).toBe(204);
});

it("asks a remote server's from there, or at that server", async () => {
  const connectTo = vi.fn(async () => {});
  h.remote = { host: "127.0.0.1", connectTo };
  h.networks = {};
  await probe.connect(container({ serverId: "s" }), 1000);
  expect(connectTo).toHaveBeenCalledWith("c", port, 1000);
  expect(await probe.requestContainer(container({ serverId: "s" }), "/up", 1000)).toBe(204);
});
