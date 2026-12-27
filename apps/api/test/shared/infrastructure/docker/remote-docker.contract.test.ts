import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RemoteDocker } from "@/shared/infrastructure/docker/remote-docker";
import { shellWords, startSshServer } from "@test/support/ssh-server";

import type { FakeSshServer, SshAnswer } from "@test/support/ssh-server";

/**
 * What a remote server is told over SSH, and what is made of its answers.
 * Written against the class as it was before it joined `shared/`. Since then,
 * as on this machine: a container is told to stop before it is removed, and not
 * even that until its image is there; a variable of several lines arrives whole
 * to a one-off; and a list that fails is not an empty one.
 */

let server: FakeSshServer;
/** By a piece of the command; what is not here works and prints nothing. */
let answers: Record<string, SshAnswer>;
const connect = async (username = "root") => {
  server = await startSshServer((command) => {
    const key = Object.keys(answers).find((piece) => command.includes(piece));
    return key ? answers[key]! : { code: 0 };
  }, username);
  return new RemoteDocker(server.connection);
};
const prints = (text: string): SshAnswer => ({ code: 0, out: [text] });
beforeEach(() => void (answers = { "docker run -d": prints("0123456789abcdef\n") }));
afterEach(() => server.close());

const ran = (piece: string) => server.commands.filter((command) => command.includes(piece));
/** The value of each time a flag is there. */
const flags = (command: string, flag: string) => {
  const words = shellWords(command);
  return words.flatMap((word, i) => (word === flag ? [words[i + 1]] : []));
};

describe("starting a container", () => {
  it("passes everything it is asked for, whatever is in it", async () => {
    const docker = await connect();
    const id = await docker.createAndStart({
      name: "dk-web",
      image: "nginx",
      env: ["A=it's $HOME", "B=1\n2"],
      ports: [
        { host: 80, container: 8080 },
        { host: 53, container: 53, protocol: "udp" },
      ],
      volumes: ["data:/data"],
      networkName: "net",
      labels: { rule: "Host(`a.io`)" },
      command: ["sh", "-c", "echo $A; ls"],
      cpuMillicores: 1500,
      memoryMb: 64,
      stopSignal: "SIGINT",
      stopTimeout: 30,
      openStdin: true,
      securityOpt: ["no-new-privileges:true"],
      capDrop: ["MKNOD"],
      pidsLimit: 100,
    });
    expect(id).toBe("0123456789ab");
    expect(ran("network create")[0]).toMatch(/^docker network create 'net'/);
    const [command] = ran("docker run");
    const values = (flag: string) => flags(command!, flag);
    expect(values("--name")).toEqual(["dk-web"]);
    expect(values("--restart")).toEqual(["unless-stopped"]);
    expect([...values("--cpus"), ...values("--memory"), ...values("--memory-swap")]).toEqual([
      "1.5",
      "64m",
      "64m",
    ]);
    expect(values("--network")).toEqual(["net"]);
    expect(values("-e")).toEqual(["A=it's $HOME", "B=1\n2"]);
    expect(values("-p")).toEqual(["80:8080", "53:53/udp"]);
    expect(values("-v")).toEqual(["data:/data"]);
    expect(values("--label")).toEqual(["rule=Host(`a.io`)"]);
    expect([...values("--stop-signal"), ...values("--stop-timeout")]).toEqual(["SIGINT", "30"]);
    expect([
      ...values("--security-opt"),
      ...values("--cap-drop"),
      ...values("--pids-limit"),
    ]).toEqual(["no-new-privileges:true", "MKNOD", "100"]);
    expect(shellWords(command!)).toContain("-i");
    expect(shellWords(command!).slice(-4)).toEqual(["nginx", "sh", "-c", "echo $A; ls"]);
  });

  it("asks for permission unless it is root, and says why it fails", async () => {
    const docker = await connect("ana");
    answers = { "docker run -d": { code: 125, err: "port is taken" } };
    await expect(docker.createAndStart({ name: "a", image: "b" })).rejects.toThrow(
      "Failed to start container: port is taken",
    );
    expect(server.commands.every((command) => command.startsWith("sudo docker "))).toBe(true);
  });

  it("replaces the one that has its name, once told to stop", async () => {
    await (await connect()).createAndStart({ name: "a", image: "b" });
    const [removal] = ran("rm -f");
    expect(removal).toMatch(/docker stop 'a'.*docker rm -f 'a'/);
    expect(server.commands.indexOf(removal!)).toBeLessThan(
      server.commands.indexOf(ran("docker run")[0]!),
    );
  });

  it("downloads the image first, and only if it is missing", async () => {
    const docker = await connect();
    await docker.createAndStart({ name: "a", image: "b" });
    expect(ran("docker pull")).toEqual([]);
    answers["image inspect"] = { code: 1, err: "Error: No such image: b" };
    await docker.createAndStart({ name: "a", image: "b" });
    const order = ["docker pull 'b'", "docker rm -f 'a'", "docker run"].map((piece) =>
      server.commands.lastIndexOf(ran(piece).at(-1)!),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
  });
});

describe("an application", () => {
  const app = {
    name: "dk-web",
    image: "deploykit/web:abc",
    env: ["A=1"],
    port: 80,
    domains: [{ domain: "a.io", https: false, port: 80 }],
    labels: { "deploykit.service": "id" },
    skipPull: true,
  };

  it("has every replica behind the same route", async () => {
    answers["ps -a"] = prints("old1 dk-web running\nold2 dk-web-r1 running\n");
    const id = await (await connect()).deployApp({ ...app, replicas: 2 });
    expect(id).toBe("0123456789ab");
    const [one, two] = ran("docker run");
    expect([flags(one!, "--name"), flags(two!, "--name")]).toEqual([["dk-web"], ["dk-web-r1"]]);
    expect(flags(one!, "--label")).toEqual(flags(two!, "--label"));
    expect(flags(one!, "--label")).toEqual(
      expect.arrayContaining([
        "deploykit.managed=true",
        "deploykit.service=id",
        "traefik.http.routers.dk-web.rule=Host(`a.io`)",
      ]),
    );
    expect(flags(one!, "--network")).toEqual(["deploykit-network"]);
    // The previous ones, before any new one.
    const removal = ran("rm -f").find((command) => command.includes("old1"))!;
    expect(removal).toMatch(/docker stop -t 10 old1 old2.*docker rm -f old1 old2/);
    expect(server.commands.indexOf(removal)).toBeLessThan(server.commands.indexOf(one!));
  });

  it("goes on running if the new image is not there, which nobody else has", async () => {
    answers["ps -a"] = prints("old1 dk-web running\n");
    answers["image inspect"] = { code: 1, err: "Error: No such image" };
    await expect((await connect()).deployApp(app)).rejects.toThrow(/deploykit\/web:abc.*not on/);
    expect(ran("rm -f")).toEqual([]);
    expect([...ran("docker pull"), ...ran("docker run")]).toEqual([]);
  });
});

describe("the containers of a service", () => {
  it("are listed by name, and act together", async () => {
    answers["ps -a"] = prints("b2 dk-web-r1 exited\na1 dk-web running\n");
    const docker = await connect();
    expect(await docker.listServiceContainers("id")).toEqual([
      { id: "a1", name: "dk-web", state: "running" },
      { id: "b2", name: "dk-web-r1", state: "exited" },
    ]);
    expect(ran("ps -a")[0]).toContain("label=deploykit.service=id");
    await docker.startServiceContainers("id");
    await docker.stopServiceContainers("id");
    expect(server.commands.some((command) => /docker start \w\w \w\w$/.test(command))).toBe(true);
    expect(server.commands.some((command) => /docker stop -t 10 \w\w \w\w$/.test(command))).toBe(
      true,
    );
  });

  it("may be none", async () => {
    const docker = await connect();
    await docker.startServiceContainers("id");
    await docker.stopServiceContainers("id");
    await docker.removeServiceContainers("id");
    expect(server.commands.every((command) => command.includes("ps -a"))).toBe(true);
  });

  it("are not taken for none when they cannot be listed", async () => {
    answers["ps -a"] = { code: 1, err: "no daemon" };
    const docker = await connect();
    await expect(docker.listServiceContainers("id")).rejects.toThrow("no daemon");
    await expect(docker.stopServiceContainers("id")).rejects.toThrow("no daemon");
  });
});

describe("one container", () => {
  it("starts, stops and goes", async () => {
    const docker = await connect();
    await docker.start("c");
    await docker.stop("c");
    await docker.stopAndRemove("c");
    expect(server.commands.join("; ")).toMatch(
      /^docker start 'c'; docker stop -t 10 'c'; docker stop -t 10 'c'.*docker rm -f 'c'/,
    );
    answers = { docker: { code: 1, err: "No such container" } };
    await expect(docker.start("c")).rejects.toThrow("Failed to start: No such container");
    await expect(docker.stop("c")).rejects.toThrow("Failed to stop: No such container");
    // Somebody may have removed it.
    await docker.stopAndRemove("c");
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await docker.getStats("c")).toBeNull();
  });

  it("takes its anonymous volumes with it only if it ran a one-off command", async () => {
    const docker = await connect();
    await docker.removeOneOff("dk-oneoff-1");
    expect(server.commands.at(-1)).toMatch(/docker stop .*docker rm -f -v 'dk-oneoff-1'/);
    await docker.stopAndRemove("c");
    expect(server.commands.at(-1)).not.toContain("-v");
  });

  it("tells about itself", async () => {
    const mounts = [{ Name: "v", Source: "/s", Destination: "/d", RW: false }];
    answers = {
      ".Mounts": prints(JSON.stringify(mounts)),
      ".Config.Volumes": prints('{"/data":{}}\n'),
      StartedAt: prints("2026-01-01T00:00:00Z\n"),
      "docker logs": prints("a line\n"),
      "docker stats": prints("12.50%|||1.5MiB / 2GiB|||0.07%|||1.2kB / 3MB\n"),
    };
    const docker = await connect();
    expect(await docker.getContainerMounts("c")).toEqual([
      { source: "/s", destination: "/d", name: "v", rw: false },
    ]);
    expect(await docker.getImageVolumes("i")).toEqual(["/data"]);
    expect(await docker.getStartedAt("c")).toBe("2026-01-01T00:00:00Z");
    expect(await docker.getLogs("c", 5)).toBe("a line\n");
    expect(ran("docker logs")[0]).toMatch(/--tail 5 --timestamps 'c' 2>&1$/);
    expect(await docker.getStats("c")).toEqual({
      cpu: 12.5,
      memory: { used: 1572864, total: 2147483648, percent: 0.07 },
      network: { rx: 1200, tx: 3000000 },
    });
    answers[".Config.Volumes"] = prints("null\n");
    expect(await docker.getImageVolumes("i")).toEqual([]);
  });

  it("is reached from its own server", async () => {
    answers = { NetworkSettings: prints("172.18.0.5\n") };
    const docker = await connect();
    await docker.connectTo("c", 5432, 2000);
    expect(server.commands[1]).toBe("timeout 2 bash -c 'exec 3<>/dev/tcp/172.18.0.5/5432'");
    answers.timeout = { code: 1 };
    await expect(docker.connectTo("c", 1, 2000)).rejects.toThrow("Nothing answers on port 1");
    answers = { NetworkSettings: prints("\n") };
    await expect(docker.connectTo("c", 1, 2000)).rejects.toThrow("The container is not running");
  });
});

describe("a one-off command", () => {
  const spec = {
    image: "alpine",
    name: "dk-oneoff-1",
    cmd: ["/bin/sh", "-lc", "echo 'hi' $A"],
    env: ["A=it's", "SECRET=hunter2"],
    labels: { "deploykit.run": "1" },
    volumes: ["v:/v"],
    networkName: "net",
    cpuMillicores: 500,
    memoryMb: 64,
    timeoutMs: 5000,
  };
  let printed = "";
  const print = (text: string) => void (printed += text);
  beforeEach(() => void (printed = ""));

  it("ends as the command does, without its secrets among the arguments", async () => {
    answers = { "docker run": { code: 3, out: ["out"], err: "err" } };
    const docker = await connect();
    expect(await docker.runOneOff(spec, print)).toEqual({
      exitCode: 3,
      containerId: null,
      timedOut: false,
    });
    expect(printed).toBe("outerr");
    const [sh, flag, run] = shellWords(ran("docker run")[0]!) as [string, string, string];
    expect([sh, flag]).toEqual(["sh", "-c"]);
    expect(run).not.toContain("hunter2");
    expect(run).toMatch(/--rm/);
    expect(flags(run, "--restart")).toEqual(["no"]);
    expect(flags(run, "--name")).toEqual(["dk-oneoff-1"]);
    expect(flags(run, "--network")).toEqual(["net"]);
    expect(flags(run, "--label")).toEqual(["deploykit.run=1"]);
    expect([...flags(run, "-v"), ...flags(run, "--cpus"), ...flags(run, "--memory")]).toEqual([
      "v:/v",
      "0.5",
      "64m",
    ]);
    const file = flags(run, "--env-file")[0]!;
    expect(ran("docker run")[0]!.split("__code=$?")[1]).toContain(`rm -f '${file}'`);
  });

  it("gets variables of several lines whole, with sudo too", async () => {
    const docker = await connect("ana");
    const key = "-----BEGIN-----\nit's\n";
    await docker.runOneOff({ ...spec, env: ["A=1", `KEY=${key}`] }, print);
    const [write, run] = server.commands;
    const [sudo, sh, flag, script] = shellWords(run!);
    expect([sudo, sh, flag]).toEqual(["sudo", "sh", "-c"]);
    expect(flags(script!, "-e")).toEqual(["KEY"]);
    expect(flags(script!, "--env-file")).toEqual(["/tmp/dk-oneoff-1.env"]);
    expect(script).toMatch(/^\. '\/tmp\/dk-oneoff-1\.env\.sh' && docker run /);
    expect(run).not.toContain("BEGIN");
    expect(write).toContain("umask 077");
    expect(shellWords(write!)).toContain(`export KEY='-----BEGIN-----\nit'"'"'s\n'`);

    const odd = docker.runOneOff({ ...spec, env: ["A-B=1\n2"] }, print);
    await expect(odd).rejects.toThrow('"A-B" has several lines');
  });

  it("is stopped, and leaves nothing, when its time is up", async () => {
    answers = { "docker run": { hangs: true } };
    const docker = await connect();
    expect(await docker.runOneOff({ ...spec, timeoutMs: 300 }, print)).toMatchObject({
      exitCode: -1,
      timedOut: true,
    });
    expect(server.commands.at(-1)).toMatch(/docker kill 'dk-oneoff-1'.*rm -f .*dk-oneoff-1/);
  });

  it("explains that the image has no shell, but not of a script that is missing", async () => {
    const reason = "docker: Error response from daemon: OCI runtime create failed: no such file";
    answers = { "docker run": { code: 127, err: reason } };
    const docker = await connect();
    await docker.runOneOff(spec, print);
    expect(printed).toContain("no /bin/sh");
    printed = "";
    answers = { "docker run": { code: 127, err: "./x.sh: No such file or directory" } };
    await docker.runOneOff(spec, print);
    expect(printed).toBe("./x.sh: No such file or directory");
  });
});
