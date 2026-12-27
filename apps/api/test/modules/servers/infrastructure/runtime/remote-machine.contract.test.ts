import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  sshDockerHealthCheck,
  sshGetServerInfo,
  sshInstallDocker,
} from "../../../../../src/modules/servers/infrastructure/runtime/remote-machine";
import { startSshServer } from "../../../../support/ssh-server";

import type { FakeSshServer, SshAnswer } from "../../../../support/ssh-server";

/**
 * What a remote server is asked, and what is made of its answers. Written
 * against the functions as they were before they joined the module.
 */

let server: FakeSshServer;
/** By a piece of the command; what is not here works and prints nothing. */
let answers: Record<string, SshAnswer>;
const connect = async (username = "root") => {
  server = await startSshServer((command) => {
    const key = Object.keys(answers).find((piece) => command.includes(piece));
    return key ? answers[key]! : { code: 0 };
  }, username);
  return server.connection;
};
beforeEach(() => void (answers = {}));
afterEach(() => server.close());

describe("its Docker", () => {
  const which = { out: ["/usr/bin/docker\n"], code: 0 };

  it("is found, with what it holds", async () => {
    answers = { which, "docker info": { out: ["27.1|||3|||12\n"], code: 0 } };
    expect(await sshDockerHealthCheck(await connect("ana"))).toEqual({
      connected: true,
      dockerInstalled: true,
      dockerVersion: "27.1",
      containers: 3,
      images: 12,
    });
    expect(server.commands[1]).toMatch(/^sudo \/usr\/bin\/docker info /);
  });

  it("may be missing or not work", async () => {
    answers = { which: { out: ["__NOT_FOUND__\n"], code: 0 } };
    const connection = await connect();
    expect(await sshDockerHealthCheck(connection)).toEqual({
      connected: true,
      dockerInstalled: false,
      error: "Docker is not installed on this server",
    });
    answers = { which, "docker info": { out: ["no daemon\n"], code: 1 } };
    expect(await sshDockerHealthCheck(connection)).toEqual({
      connected: true,
      dockerInstalled: true,
      error: "Docker installed but not working: no daemon",
    });
    expect(server.commands.at(-1)).toMatch(/^\/usr\/bin\/docker info /);
  });

  it("is not looked for if nobody answers", async () => {
    const stranger = { ...(await connect()), username: "other" };
    expect(await sshDockerHealthCheck(stranger)).toMatchObject({
      connected: false,
      dockerInstalled: false,
      error: expect.stringMatching(/authentication methods failed/),
    });
  });
});

it("tells its resources, or nothing", async () => {
  answers = {
    nproc: { out: ["CPU:4\nMEM:8000\nDISK:0\nUP:up 1:02\nOS:Debian 12\n"], code: 0 },
  };
  const connection = await connect();
  expect(await sshGetServerInfo(connection)).toEqual({
    os: "Debian 12",
    cpuCores: 4,
    totalMemory: 8000,
    totalDisk: undefined,
    uptime: "up 1:02",
  });
  answers = { nproc: { code: 1 } };
  expect(await sshGetServerInfo(connection)).toEqual({});
  expect(await sshGetServerInfo({ ...connection, username: "other" })).toEqual({});
});

describe("installing Docker", () => {
  const version = { out: ["Docker version 27.1.1, build 63125\n"], code: 0 };

  it("starts it, and lets the user in", async () => {
    answers = { "--version": version };
    expect(await sshInstallDocker(await connect("ana"))).toEqual({
      success: true,
      version: "27.1.1",
    });
    expect(server.commands).toEqual([
      "curl -fsSL https://get.docker.com | sudo sh 2>&1",
      "sudo systemctl enable docker 2>&1",
      "sudo systemctl start docker 2>&1",
      "sudo usermod -aG docker 'ana' 2>&1",
      "sudo docker --version 2>&1",
    ]);
  });

  it("tells what went wrong", async () => {
    answers = { "get.docker.com": { out: ["no space"], code: 1 } };
    const connection = await connect();
    expect(await sshInstallDocker(connection)).toEqual({
      success: false,
      error: "Install script failed: no space",
    });
    answers = { "--version": { code: 127 } };
    expect(await sshInstallDocker(connection)).toEqual({
      success: false,
      error: "Docker installed but failed to start",
    });
    expect(server.commands.join()).not.toContain("sudo");
  });
});
