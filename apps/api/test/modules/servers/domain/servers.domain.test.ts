import { describe, expect, it } from "vitest";

import { Server } from "../../../../src/modules/servers/domain/server.entity";
import { SshKey } from "../../../../src/modules/servers/domain/ssh-key.entity";

const remote = () =>
  Server.remote({ name: "n", host: "h", port: 22, username: "root", sshKeyId: "k" });
const FOUND = {
  status: "connected",
  dockerInstalled: true,
  dockerVersion: "27",
  cpuCores: 4,
  totalMemory: 8,
  totalDisk: 9,
} as const;

describe("Server", () => {
  it("changes only the settings it is given", () => {
    const server = remote();
    server.configure({ port: 23, host: undefined });
    expect(server.toState()).toMatchObject({ port: 23, host: "h", sshKeyId: "k" });
  });

  it("keeps what it knew of a machine out of reach, and forgets what is gone", () => {
    const server = remote();
    server.recordHealth(FOUND);
    server.recordHealth({ status: "error", dockerInstalled: false });
    expect(server.toState()).toMatchObject({ status: "error", dockerVersion: "27", totalCpu: 4 });
    server.recordHealth({ status: "disconnected", dockerInstalled: false, cpuCores: 4 });
    expect(server.toState()).toMatchObject({
      status: "disconnected",
      dockerVersion: null,
      totalCpu: 4,
      totalMemory: null,
    });
  });

  it("only installs Docker on other machines", () => {
    expect(() => remote().assertCanInstallDocker()).not.toThrow();
    expect(() => Server.local().assertCanInstallDocker()).toThrow("local server");
  });
});

it("an SSH key shows everything but its private half", () => {
  const key = SshKey.create({
    name: "n",
    type: "rsa",
    publicKey: "pub",
    privateKey: "sealed",
    fingerprint: "f",
    createdBy: "u",
  });
  key.describe({ description: "d", name: undefined });
  const { privateKey, ...rest } = key.toState();
  expect(privateKey).toBe("sealed");
  expect(key.toPublic()).toEqual(rest);
  expect(rest).toMatchObject({ name: "n", description: "d" });
});
