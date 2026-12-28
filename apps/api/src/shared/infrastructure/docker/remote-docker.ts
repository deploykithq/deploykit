import { shellEscape } from "@/shared/infrastructure/ssh/shell-escape";
import { RemoteShell } from "@/shared/infrastructure/ssh/remote-shell";
import { SshTimeoutError } from "@/shared/infrastructure/ssh/ssh-client";
import { execInRemoteContainer } from "./container-exec";
import { parseUsage, USAGE_FORMAT } from "./container-usage";
import { deployApp } from "./deploy-app";
import { ImageMissingError } from "./image-missing-error";
import { explainStartFailure } from "./one-off";
import { remoteEnv } from "./remote-env";

import type { SSHConnectionOpts } from "@/shared/infrastructure/ssh/ssh-client";
import type { ContainerExecOptsI } from "./container-exec";
import type {
  AppSpec,
  ContainerMount,
  ContainerSpec,
  ContainerUsage,
  DockerHost,
  ServiceContainer,
} from "./docker-host";
import type { OneOffResultI, OneOffSpecI } from "./one-off";

/** Docker on another machine, through its command line and SSH. */
export class RemoteDocker implements DockerHost {
  /** For what is not about containers, such as cloning. */
  readonly shell: RemoteShell;

  constructor(connection: SSHConnectionOpts) {
    this.shell = new RemoteShell(connection);
  }

  get host(): string {
    return this.shell.host;
  }

  /** From the server itself: only there are its containers' own ports open. */
  async connectTo(containerId: string, port: number, timeoutMs: number): Promise<void> {
    const format = '{{(index .NetworkSettings.Networks "deploykit-network").IPAddress}}';
    const found = await this.shell.docker(
      `inspect -f ${shellEscape(format)} ${shellEscape(containerId)}`,
      15_000,
    );
    const address = found.stdout.trim();
    if (found.code !== 0 || !/^[\da-f.:]+$/i.test(address)) {
      throw new Error("The container is not running");
    }
    const open = shellEscape(`exec 3<>/dev/tcp/${address}/${Number(port)}`);
    const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
    const { code } = await this.shell.run(`timeout ${seconds} bash -c ${open}`, timeoutMs + 15_000);
    if (code !== 0) throw new Error(`Nothing answers on port ${port}`);
  }

  async pullImage(imageName: string): Promise<void> {
    const result = await this.shell.docker(`pull ${shellEscape(imageName)}`, 300_000);
    if (result.code !== 0) {
      throw new Error(`Failed to pull image: ${result.stderr || result.stdout}`);
    }
  }

  async createAndStart(opts: ContainerSpec): Promise<string> {
    // Ensure network exists
    if (opts.networkName) {
      await this.shell.docker(
        `network create ${shellEscape(opts.networkName)} 2>/dev/null || true`,
      );
    }

    // Before anything is removed.
    await this.prepareImage(opts.image, opts);

    // Told to stop first, or it would have no time to end what it is doing.
    await this.remove(shellEscape(opts.name));

    // Build docker run command — every value is shell-escaped
    const args: string[] = ["run", "-d", "--name", shellEscape(opts.name)];

    // Restart policy
    args.push("--restart", shellEscape(opts.restartPolicy || "unless-stopped"));

    // Resource limits
    if (opts.cpuMillicores) {
      args.push("--cpus", String(opts.cpuMillicores / 1000));
    }
    if (opts.memoryMb) {
      args.push("--memory", `${opts.memoryMb}m`);
      args.push("--memory-swap", `${opts.memoryMb}m`);
    }

    if (opts.openStdin) args.push("-i");
    if (opts.stopSignal) args.push("--stop-signal", shellEscape(opts.stopSignal));
    if (opts.stopTimeout) {
      args.push("--stop-timeout", String(Number(opts.stopTimeout)));
    }
    for (const opt of opts.securityOpt ?? []) args.push("--security-opt", shellEscape(opt));
    for (const cap of opts.capDrop ?? []) args.push("--cap-drop", shellEscape(cap));
    if (opts.pidsLimit) args.push("--pids-limit", String(Number(opts.pidsLimit)));

    // Network
    if (opts.networkName) {
      args.push("--network", shellEscape(opts.networkName));
    }

    // Env vars (properly escaped to prevent injection)
    if (opts.env) {
      for (const e of opts.env) {
        args.push("-e", shellEscape(e));
      }
    }

    // Ports
    if (opts.ports) {
      for (const p of opts.ports) {
        const proto = p.protocol === "udp" ? "/udp" : "";
        args.push("-p", `${Number(p.host)}:${Number(p.container)}${proto}`);
      }
    }

    // Volumes
    if (opts.volumes) {
      for (const v of opts.volumes) {
        args.push("-v", shellEscape(v));
      }
    }

    // Labels
    if (opts.labels) {
      for (const [k, v] of Object.entries(opts.labels)) {
        args.push("--label", shellEscape(`${k}=${v}`));
      }
    }

    // Image
    args.push(shellEscape(opts.image));

    // Command
    if (opts.command) {
      args.push(...opts.command.map((c) => shellEscape(c)));
    }

    const result = await this.shell.docker(args.join(" "), 120_000);

    if (result.code !== 0) {
      throw new Error(`Failed to start container: ${result.stderr || result.stdout}`);
    }

    return result.stdout.trim().slice(0, 12); // container ID
  }

  /**
   * Real mounts on a container as reported by the remote daemon. Used after
   * start to verify that every configured volume was actually applied.
   */
  async getContainerMounts(containerId: string): Promise<ContainerMount[]> {
    const result = await this.shell.docker(
      `inspect --format '{{json .Mounts}}' ${shellEscape(containerId)}`,
      30_000,
    );
    if (result.code !== 0) {
      throw new Error(`Failed to inspect container mounts: ${result.stderr || result.stdout}`);
    }
    let mounts: any[];
    try {
      mounts = JSON.parse(result.stdout.trim() || "[]") ?? [];
    } catch {
      throw new Error("Could not parse container mounts from remote daemon");
    }
    return mounts.map((m: any) => ({
      source: m.Source || "",
      destination: m.Destination || "",
      name: m.Name,
      rw: m.RW !== false,
    }));
  }

  async getImageVolumes(imageTag: string): Promise<string[]> {
    const result = await this.shell.docker(
      `image inspect --format '{{json .Config.Volumes}}' ${shellEscape(imageTag)}`,
      30_000,
    );
    if (result.code !== 0) {
      throw new Error(`Failed to inspect image volumes: ${result.stderr || result.stdout}`);
    }
    try {
      return Object.keys(JSON.parse(result.stdout.trim() || "null") ?? {});
    } catch {
      throw new Error("Could not parse image volumes from remote daemon");
    }
  }

  deployApp(spec: AppSpec): Promise<string> {
    return deployApp(this, spec);
  }

  async listServiceContainers(serviceId: string): Promise<ServiceContainer[]> {
    const label = shellEscape(`label=deploykit.service=${serviceId}`);
    const result = await this.shell.docker(
      `ps -a --filter ${label} --format "{{.ID}} {{.Names}} {{.State}}"`,
      15_000,
    );
    if (result.code !== 0) {
      throw new Error(`Failed to list containers: ${result.stderr || result.stdout}`);
    }
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [id = "", name = "", state = ""] = line.split(/\s+/);
        return { id, name, state };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Runs `act` with the ids of the containers of a service, if it has any. */
  private async withContainersOf(
    serviceId: string,
    act: (ids: string) => Promise<unknown>,
  ): Promise<void> {
    const containers = await this.listServiceContainers(serviceId);
    if (containers.length > 0) await act(containers.map(({ id }) => id).join(" "));
  }

  startServiceContainers(serviceId: string): Promise<void> {
    return this.withContainersOf(serviceId, (ids) => this.shell.docker(`start ${ids}`, 30_000));
  }

  stopServiceContainers(serviceId: string): Promise<void> {
    return this.withContainersOf(serviceId, (ids) =>
      this.shell.docker(`stop -t 10 ${ids}`, 60_000),
    );
  }

  removeServiceContainers(serviceId: string): Promise<void> {
    return this.withContainersOf(serviceId, (ids) => this.remove(ids, "-t 10 "));
  }

  /** Does not mind if they are not there. `names` are already escaped. */
  private async remove(names: string, stopFlags = "", rmFlags = ""): Promise<void> {
    const { sudo } = this.shell;
    await this.shell.docker(
      `stop ${stopFlags}${names} 2>/dev/null; ${sudo}docker rm -f ${rmFlags}${names} 2>/dev/null || true`,
      90_000,
    );
  }

  async start(containerId: string): Promise<void> {
    const result = await this.shell.docker(`start ${shellEscape(containerId)}`, 30_000);
    if (result.code !== 0) throw new Error(`Failed to start: ${result.stderr}`);
  }

  async stop(containerId: string): Promise<void> {
    const result = await this.shell.docker(`stop -t 10 ${shellEscape(containerId)}`, 30_000);
    if (result.code !== 0) throw new Error(`Failed to stop: ${result.stderr}`);
  }

  stopAndRemove(containerId: string): Promise<void> {
    return this.remove(shellEscape(containerId), "-t 10 ");
  }

  async getLogs(containerId: string, tail = 100): Promise<string> {
    const result = await this.shell.docker(
      `logs --tail ${Number(tail)} --timestamps ${shellEscape(containerId)} 2>&1`,
      15_000,
    );
    return result.stdout;
  }

  async getStats(containerId: string): Promise<ContainerUsage | null> {
    const result = await this.shell.docker(
      `stats --no-stream --format "${USAGE_FORMAT}" ${shellEscape(containerId)}`,
      15_000,
    );
    if (result.code === 0) return parseUsage(result.stdout);
    console.error(`[docker] getStats failed for ${containerId}:`, result.stderr.trim());
    return null;
  }

  async hasImage(image: string): Promise<boolean> {
    const result = await this.shell.docker(
      `image inspect --format '{{.Id}}' ${shellEscape(image)}`,
      30_000,
    );
    if (result.code === 0) return true;
    if (/no such image/i.test(result.stderr)) return false;
    throw new Error(`Failed to look for an image: ${result.stderr || result.stdout}`);
  }

  async prepareImage(image: string, { skipPull }: { skipPull?: boolean }): Promise<void> {
    if (await this.hasImage(image)) return;
    if (skipPull) throw new ImageMissingError(image);
    await this.pullImage(image);
  }

  async getStartedAt(containerId: string): Promise<string | null> {
    const result = await this.shell.docker(
      `inspect -f '{{.State.StartedAt}}' ${shellEscape(containerId)}`,
    );
    if (result.code !== 0) throw new Error(result.stderr || result.stdout);
    return result.stdout.trim() || null;
  }

  execInContainer(containerId: string, argv: string[], opts: ContainerExecOptsI): Promise<void> {
    return execInRemoteContainer(
      this.shell.connection,
      `${this.shell.sudo}docker`,
      containerId,
      argv,
      opts,
    );
  }

  removeOneOff(name: string): Promise<void> {
    return this.remove(shellEscape(name), "-t 10 ", "-v ");
  }

  /**
   * The output is only known when the command ends: SSH exec here is not
   * streaming, exactly as remote image builds already behave.
   */
  async runOneOff(spec: OneOffSpecI, onLog: (chunk: string) => void): Promise<OneOffResultI> {
    const { sudo } = this.shell;
    const env = remoteEnv(`/tmp/${spec.name}.env`, spec.env);
    const flags = [
      "--rm",
      "--restart no",
      `--name ${shellEscape(spec.name)}`,
      `--network ${shellEscape(spec.networkName)}`,
      ...env.flags,
      ...Object.entries(spec.labels).map(([k, v]) => `--label ${shellEscape(`${k}=${v}`)}`),
      ...(spec.volumes ?? []).map((volume) => `-v ${shellEscape(volume)}`),
      ...(spec.cpuMillicores ? [`--cpus ${spec.cpuMillicores / 1000}`] : []),
      ...(spec.memoryMb ? [`--memory ${spec.memoryMb}m --memory-swap ${spec.memoryMb}m`] : []),
    ].join(" ");
    const run = `${env.load} && docker run ${flags} ${shellEscape(spec.image)} ${spec.cmd
      .map(shellEscape)
      .join(" ")}`;

    try {
      const written = await this.shell.run(env.write);
      if (written.code !== 0) throw new Error(`Failed to pass the environment: ${written.stderr}`);
      // In one shell with its variables, which `sudo` would drop.
      const { code, stdout, stderr } = await this.shell.run(
        `${sudo}sh -c ${shellEscape(run)}; __code=$?; ${env.remove}; exit $__code`,
        spec.timeoutMs,
      );
      const output = `${stdout}${stderr}`;
      // Docker's own words, not those of a command that ends the same way.
      const isDockers = code >= 125 && code <= 127 && /^docker: /m.test(stderr);
      if (isDockers) onLog(`${explainStartFailure(new Error(output), spec.image)}\n`);
      else if (output) onLog(output);
      return { exitCode: code, containerId: null, timedOut: false };
    } catch (err) {
      // Hanging up stops nothing there: the command goes on by itself.
      const name = shellEscape(spec.name);
      await this.shell
        .run(`${sudo}docker kill ${name} 2>/dev/null || true; ${env.remove}`, 30_000)
        .catch(() => {});
      if (!(err instanceof SshTimeoutError)) throw err;
      return { exitCode: -1, containerId: null, timedOut: true };
    }
  }
}
