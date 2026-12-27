import { autoMapImageVolumes } from "../../../../lib/volumes";
import { getDockerForServer } from "../../../../services/docker-factory";

import type { DockerService } from "../../../../services/docker";
import type { DockerServiceI } from "../../../../services/docker-factory";
import type { ContainerStats } from "../../../../shared/domain/container-stats";
import type {
  ApplicationRef,
  ApplicationRuntime,
  ContainerInstance,
  DeploySpec,
  RunSpec,
} from "../../domain/application-runtime";
import type { Print } from "../../domain/print";

const dockerOn = async (serverId: string | null): Promise<DockerServiceI> =>
  (await getDockerForServer(serverId)).docker;

export class DockerApplicationRuntime implements ApplicationRuntime {
  async start({ id, serverId }: ApplicationRef): Promise<void> {
    await (await dockerOn(serverId)).startServiceContainers(id);
  }

  async stop({ id, serverId }: ApplicationRef): Promise<void> {
    await (await dockerOn(serverId)).stopServiceContainers(id);
  }

  async remove({ id, serverId }: ApplicationRef): Promise<void> {
    await (await dockerOn(serverId)).removeServiceContainers(id);
  }

  async removeContainer(serverId: string | null, containerId: string): Promise<void> {
    await (await dockerOn(serverId)).stopAndRemove(containerId);
  }

  async isImageGone(serverId: string | null, image: string): Promise<boolean> {
    const { docker, isRemote } = await getDockerForServer(serverId);
    // Over SSH there is no such check: running the image fails clearly instead.
    return !isRemote && !(await (docker as DockerService).imageExistsLocally(image));
  }

  async pull(serverId: string | null, image: string): Promise<void> {
    await (await dockerOn(serverId)).pullImage(image);
  }

  async run(spec: RunSpec): Promise<string> {
    const { name, serverId, volumes } = spec.application.toState();
    const docker = await dockerOn(serverId);
    const all = await this.volumesFor(docker, name, spec.image, volumes ?? []);
    return this.launch(docker, spec, all, { "deploykit.rollback": "true" }, true);
  }

  async deploy(spec: DeploySpec): Promise<string> {
    const { application, image, commitHash, domains, mayPull, print } = spec;
    const app = application.toState();
    const docker = await dockerOn(app.serverId);
    const volumes = await this.volumesFor(docker, app.name, image, app.volumes ?? [], print);
    if (volumes.length > 0) print(`Volumes: ${volumes.join(", ")}\n`);
    if (app.replicas > 1) {
      print(
        domains.length > 0
          ? `Replicas: ${app.replicas}\n`
          : "Replicas require a domain; deploying a single instance.\n",
      );
    }
    const labels = { "deploykit.commit": commitHash ?? "latest" };
    const containerId = await this.launch(docker, spec, volumes, labels, !mayPull);
    print(`Container started: ${containerId}\n`);
    if (volumes.length > 0) await this.verifyVolumes(docker, containerId, volumes, print);
    return containerId;
  }

  private launch(
    docker: DockerServiceI,
    { application, image, deploymentId, domains, environment }: RunSpec,
    volumes: string[],
    labels: Record<string, string>,
    skipPull: boolean,
  ): Promise<string> {
    const app = application.toState();
    const common = {
      name: `dk-${app.name}`,
      image,
      env: Object.entries(environment).map(([key, value]) => `${key}=${value}`),
      volumes: volumes.length > 0 ? volumes : undefined,
      labels: {
        "deploykit.managed": "true",
        "deploykit.project": app.projectId,
        "deploykit.service": app.id,
        "deploykit.deployment": deploymentId,
        ...labels,
      },
      skipPull,
      cpuMillicores: app.cpuLimit ?? undefined,
      memoryMb: app.memoryLimit ?? undefined,
    };

    // With domains Traefik routes to it; without, it publishes its own port,
    // which only one container can have.
    return domains.length > 0
      ? docker.deployApp({
          ...common,
          port: app.port || 3000,
          domains: domains.map(({ domain, https, port }) => ({ domain, https, port })),
          replicas: Math.max(1, app.replicas),
        })
      : docker.createAndStart({
          ...common,
          networkName: "deploykit-network",
          ports: app.port ? [{ host: app.port, container: app.port }] : [],
        });
  }

  /** By what the container has, not by what it was asked to have. */
  private async verifyVolumes(
    docker: DockerServiceI,
    containerId: string,
    volumes: string[],
    print: Print,
  ): Promise<void> {
    const mounts = await docker.getContainerMounts(containerId);
    for (const { name, source, destination, rw } of mounts) {
      print(`Mount applied: ${name ?? source} -> ${destination}${rw ? "" : " (ro)"}\n`);
    }
    const missing = volumes.filter((volume) => {
      const [from, to] = volume.split(":");
      return !mounts.some(
        ({ name, source, destination }) => destination === to && (source === from || name === from),
      );
    });
    if (missing.length > 0) {
      throw new Error(`Persistent volume(s) not applied to the container: ${missing.join(", ")}`);
    }
    print("✓ Persistent volumes verified on the running container.\n");
  }

  async isLocal(serverId: string | null): Promise<boolean> {
    return !(await getDockerForServer(serverId)).isRemote;
  }

  async scale({ id, serverId }: ApplicationRef, replicas: number): Promise<void> {
    await (await dockerOn(serverId)).scaleService(id, replicas);
  }

  async logs(serverId: string | null, containerId: string, tail: number): Promise<string> {
    return (await dockerOn(serverId)).getLogs(containerId, tail);
  }

  async stats(serverId: string | null, containerId: string): Promise<ContainerStats | null> {
    return (await dockerOn(serverId)).getStats(containerId);
  }

  async instances({ id, serverId }: ApplicationRef): Promise<ContainerInstance[]> {
    return (await dockerOn(serverId)).listServiceContainers(id);
  }

  /**
   * Those configured, and one by name for each other path the image declares:
   * Docker would give those a new, empty volume every time.
   */
  private async volumesFor(
    docker: DockerServiceI,
    appName: string,
    image: string,
    configured: string[],
    print: Print = () => {},
  ): Promise<string[]> {
    try {
      const declared = await docker.getImageVolumes(image);
      const mapped = autoMapImageVolumes(appName, declared, configured);
      for (const volume of mapped) print(`Auto-mapped image volume: ${volume}\n`);
      return [...configured, ...mapped];
    } catch (err) {
      print(`Warning: could not inspect image volumes: ${(err as Error).message}\n`);
      return configured;
    }
  }
}
