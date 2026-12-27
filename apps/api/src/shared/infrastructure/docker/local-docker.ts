import { PassThrough } from "stream";

import { connectToNetwork, docker, ensureNetwork } from "./docker-daemon";
import { execInLocalContainer } from "./container-exec";
import { usageIn } from "./container-usage";
import { deployApp, SHARED_NETWORK } from "./deploy-app";
import { ImageMissingError } from "./image-missing-error";
import { explainStartFailure } from "./one-off";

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

/** Docker on this machine, through its API. */
export class LocalDocker implements DockerHost {
  /**
   * Pull image, create container, connect to network, start it.
   * Returns the container ID.
   */
  async createAndStart(opts: ContainerSpec): Promise<string> {
    // Ensure network exists
    if (opts.networkName) {
      await ensureNetwork(opts.networkName);
    }

    // Before anything is removed.
    await this.prepareImage(opts.image, opts);

    // Remove existing container with same name
    try {
      const existing = docker.getContainer(opts.name);
      await existing.stop().catch(() => {});
      await existing.remove({ force: true });
    } catch {
      // Doesn't exist
    }

    // Build port bindings
    const portBindings: Record<string, Array<{ HostPort: string }>> = {};
    const exposedPorts: Record<string, object> = {};

    if (opts.ports) {
      for (const p of opts.ports) {
        const key = `${p.container}/${p.protocol ?? "tcp"}`;
        exposedPorts[key] = {};
        portBindings[key] = [{ HostPort: String(p.host) }];
      }
    }

    // Build volume binds
    const binds = opts.volumes || [];

    // Create container
    const container = await docker.createContainer({
      Image: opts.image,
      name: opts.name,
      Env: opts.env || [],
      ExposedPorts: exposedPorts,
      Labels: opts.labels || {},
      Cmd: opts.command,
      ...(opts.openStdin
        ? { OpenStdin: true, AttachStdin: true, StdinOnce: false, Tty: false }
        : {}),
      ...(opts.stopSignal ? { StopSignal: opts.stopSignal } : {}),
      ...(opts.stopTimeout ? { StopTimeout: opts.stopTimeout } : {}),
      HostConfig: {
        PortBindings: portBindings,
        Binds: binds,
        RestartPolicy: { Name: opts.restartPolicy || "unless-stopped" },
        ...(opts.exclusiveNetwork && opts.networkName ? { NetworkMode: opts.networkName } : {}),
        ...(opts.securityOpt ? { SecurityOpt: opts.securityOpt } : {}),
        ...(opts.capDrop ? { CapDrop: opts.capDrop } : {}),
        ...(opts.pidsLimit ? { PidsLimit: opts.pidsLimit } : {}),
        ...(opts.cpuMillicores ? { NanoCpus: opts.cpuMillicores * 1_000_000 } : {}),
        ...(opts.memoryMb
          ? {
              Memory: opts.memoryMb * 1024 * 1024,
              // Match swap to the hard limit so the container can't escape
              // its memory cap via swap.
              MemorySwap: opts.memoryMb * 1024 * 1024,
            }
          : {}),
      },
    });

    // Connect to network before starting (already attached when exclusive)
    if (opts.networkName && !opts.exclusiveNetwork) {
      await connectToNetwork(container.id, opts.networkName);
    }

    // Start
    await container.start();
    return container.id;
  }

  /**
   * Real mounts on a container as reported by the daemon. Used after start to
   * verify that every configured volume was actually applied.
   */
  async getContainerMounts(containerId: string): Promise<ContainerMount[]> {
    const info = await docker.getContainer(containerId).inspect();
    return ((info as any).Mounts || []).map((m: any) => ({
      source: m.Source || "",
      destination: m.Destination || "",
      name: m.Name,
      rw: m.RW !== false,
    }));
  }

  async getImageVolumes(imageTag: string): Promise<string[]> {
    const info = await docker.getImage(imageTag).inspect();
    return Object.keys((info as any).Config?.Volumes ?? {});
  }

  deployApp(spec: AppSpec): Promise<string> {
    return deployApp(this, spec);
  }

  /**
   * List all containers belonging to a service (by the `deploykit.service`
   * label). Used to operate on every replica of an app at once.
   */
  async listServiceContainers(serviceId: string): Promise<ServiceContainer[]> {
    const containers = await docker.listContainers({
      all: true,
      filters: { label: [`deploykit.service=${serviceId}`] },
    });
    return containers
      .map((c) => ({
        id: c.Id,
        name: (c.Names?.[0] || "").replace(/^\//, ""),
        state: c.State,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async startServiceContainers(serviceId: string): Promise<void> {
    const list = await this.listServiceContainers(serviceId);
    for (const c of list) {
      await docker
        .getContainer(c.id)
        .start()
        .catch(() => {});
    }
  }

  async stopServiceContainers(serviceId: string): Promise<void> {
    const list = await this.listServiceContainers(serviceId);
    for (const c of list) {
      await docker
        .getContainer(c.id)
        .stop({ t: 10 })
        .catch(() => {});
    }
  }

  async removeServiceContainers(serviceId: string): Promise<void> {
    const list = await this.listServiceContainers(serviceId);
    for (const c of list) {
      const container = docker.getContainer(c.id);
      await container.stop({ t: 10 }).catch(() => {});
      await container.remove({ force: true }).catch(() => {});
    }
  }

  /**
   * Scale a service to `target` replicas WITHOUT rebuilding the image.
   *
   * Scale-up clones the primary container's runtime config (Image, Env, Labels,
   * resource limits) via `docker inspect`, so new replicas are identical to the
   * running one and share its Traefik labels (load-balanced automatically).
   * Scale-down removes the highest-index replicas. The primary (index 0) is
   * never touched. Returns the resulting replica count.
   */
  async scaleService(serviceId: string, target: number): Promise<number> {
    const list = await this.listServiceContainers(serviceId);
    if (list.length === 0) return 0; // nothing deployed — nothing to clone

    const replicaSuffix = /-r(\d+)$/;
    const primary = list.find((c) => !replicaSuffix.test(c.name)) ?? list[0]!;
    const current = list.length;
    const desired = Math.max(1, target);
    if (desired === current) return current;

    if (desired > current) {
      // Scale up — clone the primary into fresh replica names.
      const info = await docker.getContainer(primary.id).inspect();
      const existing = new Set(list.map((c) => c.name));
      let i = 1;
      while (existing.size < desired) {
        const name = `${primary.name}-r${i}`;
        if (!existing.has(name)) {
          await this.cloneContainer(info, name);
          existing.add(name);
        }
        i++;
      }
    } else {
      // Scale down — drop the highest-index replicas, keep the primary.
      const replicas = list
        .filter((c) => replicaSuffix.test(c.name))
        .sort(
          (a, b) =>
            Number(b.name.match(replicaSuffix)![1]) - Number(a.name.match(replicaSuffix)![1]),
        );
      let toRemove = current - desired;
      for (const c of replicas) {
        if (toRemove <= 0) break;
        const container = docker.getContainer(c.id);
        await container.stop({ t: 10 }).catch(() => {});
        await container.remove({ force: true }).catch(() => {});
        toRemove--;
      }
    }
    return desired;
  }

  /** Create + start a copy of an inspected container under a new name. */
  private async cloneContainer(info: any, name: string): Promise<void> {
    // Clear any stale container holding the target name.
    try {
      const existing = docker.getContainer(name);
      await existing.stop({ t: 5 }).catch(() => {});
      await existing.remove({ force: true });
    } catch {
      // Doesn't exist
    }

    const cfg = info.Config || {};
    const hostCfg = info.HostConfig || {};
    const networkName = SHARED_NETWORK;
    await ensureNetwork(networkName);

    const container = await docker.createContainer({
      Image: cfg.Image,
      name,
      Env: cfg.Env || [],
      Labels: cfg.Labels || {},
      ExposedPorts: cfg.ExposedPorts || {},
      Cmd: cfg.Cmd || undefined,
      Entrypoint: cfg.Entrypoint || undefined,
      HostConfig: {
        // Drop host PortBindings: replicas reach the world through Traefik on
        // the shared network, so they must not contend for a host port.
        Binds: hostCfg.Binds || [],
        RestartPolicy: hostCfg.RestartPolicy || { Name: "unless-stopped" },
        ...(hostCfg.NanoCpus ? { NanoCpus: hostCfg.NanoCpus } : {}),
        ...(hostCfg.Memory ? { Memory: hostCfg.Memory, MemorySwap: hostCfg.MemorySwap } : {}),
      },
    });
    await connectToNetwork(container.id, networkName);
    await container.start();
  }

  async start(containerId: string): Promise<void> {
    const container = docker.getContainer(containerId);
    await container.start();
  }

  async stop(containerId: string): Promise<void> {
    const container = docker.getContainer(containerId);
    await container.stop({ t: 10 });
  }

  async stopAndRemove(containerId: string): Promise<void> {
    const container = docker.getContainer(containerId);
    await container.stop({ t: 10 }).catch(() => {});
    await container.remove({ force: true });
  }

  async pullImage(imageName: string): Promise<void> {
    return new Promise((resolve, reject) => {
      docker.pull(imageName, (err: Error | null, stream: NodeJS.ReadableStream) => {
        if (err) return reject(err);
        docker.modem.followProgress(stream, (err: Error | null) => {
          if (err) return reject(err);
          resolve();
        });
      });
    });
  }

  async getLogs(containerId: string, tail = 100): Promise<string> {
    try {
      const container = docker.getContainer(containerId);
      const logs = await container.logs({
        stdout: true,
        stderr: true,
        timestamps: true,
        tail,
        follow: false,
      });

      // Docker can return string or Buffer depending on platform/config
      if (typeof logs === "string") return logs;
      if (Buffer.isBuffer(logs)) return this.demuxStream(logs);
      return String(logs);
    } catch (err: any) {
      console.error(`[docker] getLogs failed for ${containerId}:`, err.message);
      return `Error fetching logs: ${err.message}`;
    }
  }

  async getStats(containerId: string): Promise<ContainerUsage | null> {
    try {
      return usageIn(await docker.getContainer(containerId).stats({ stream: false }));
    } catch (err) {
      console.error(`[docker] getStats failed for ${containerId}:`, (err as Error).message);
      return null;
    }
  }

  private demuxStream(buffer: Buffer | string): string {
    if (typeof buffer === "string") return buffer;
    const lines: string[] = [];
    let offset = 0;
    while (offset < buffer.length) {
      if (offset + 8 > buffer.length) break;
      const size = buffer.readUInt32BE(offset + 4);
      offset += 8;
      if (offset + size > buffer.length) break;
      lines.push(buffer.subarray(offset, offset + size).toString("utf-8"));
      offset += size;
    }
    return lines.join("");
  }

  async hasImage(imageName: string): Promise<boolean> {
    try {
      await docker.getImage(imageName).inspect();
      return true;
    } catch {
      return false;
    }
  }

  async prepareImage(image: string, { skipPull }: { skipPull?: boolean }): Promise<void> {
    if (await this.hasImage(image)) return;
    if (skipPull) throw new ImageMissingError(image);
    await this.pullImage(image);
  }

  async getStartedAt(containerId: string): Promise<string | null> {
    const { State } = await docker.getContainer(containerId).inspect();
    return State.StartedAt || null;
  }

  execInContainer(containerId: string, argv: string[], opts: ContainerExecOptsI): Promise<void> {
    return execInLocalContainer(containerId, argv, opts);
  }

  async removeOneOff(name: string): Promise<void> {
    const container = docker.getContainer(name);
    await container.stop({ t: 10 }).catch(() => {});
    await container.remove({ force: true, v: true });
  }

  /**
   * Env goes through the Docker API rather than a `-e` flag, so a service's
   * secrets never appear in the host's process list. AutoRemove is off because
   * we need `wait()`'s status code before the container disappears.
   */
  async runOneOff(spec: OneOffSpecI, onLog: (chunk: string) => void): Promise<OneOffResultI> {
    await this.prepareImage(spec.image, {});
    await ensureNetwork(spec.networkName);

    const container = await docker.createContainer({
      Image: spec.image,
      name: spec.name,
      Cmd: spec.cmd,
      Env: spec.env,
      Labels: spec.labels,
      Tty: false,
      AttachStdout: true,
      AttachStderr: true,
      HostConfig: {
        Binds: spec.volumes ?? [],
        RestartPolicy: { Name: "no" },
        AutoRemove: false,
        ...(spec.cpuMillicores ? { NanoCpus: spec.cpuMillicores * 1_000_000 } : {}),
        ...(spec.memoryMb
          ? {
              Memory: spec.memoryMb * 1024 * 1024,
              MemorySwap: spec.memoryMb * 1024 * 1024,
            }
          : {}),
      },
    });

    await connectToNetwork(container.id, spec.networkName);

    const stream = await container.attach({
      stream: true,
      stdout: true,
      stderr: true,
    });
    // Tty is false, so Docker multiplexes stdout and stderr in one stream.
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    docker.modem.demuxStream(stream, stdout, stderr);
    stdout.on("data", (c: Buffer) => onLog(c.toString("utf8")));
    stderr.on("data", (c: Buffer) => onLog(c.toString("utf8")));

    try {
      await container.start();
    } catch (err) {
      // start() is outside the try/finally below on purpose: the container
      // exists but never ran, so it has to be cleaned up here or it is left
      // behind in "created" state — holding its name against a retry.
      stdout.destroy();
      stderr.destroy();
      await container.remove({ force: true, v: true }).catch(() => {});
      throw new Error(explainStartFailure(err, spec.image));
    }

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      container.kill().catch(() => {});
    }, spec.timeoutMs);

    try {
      const result = await container.wait();
      return {
        exitCode: typeof result?.StatusCode === "number" ? result.StatusCode : -1,
        containerId: container.id,
        timedOut,
      };
    } finally {
      clearTimeout(timer);
      stdout.destroy();
      stderr.destroy();
      await container.remove({ force: true, v: true }).catch(() => {});
    }
  }
}

export const localDocker = new LocalDocker();
