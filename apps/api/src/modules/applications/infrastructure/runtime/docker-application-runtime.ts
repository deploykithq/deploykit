import { autoMapImageVolumes } from "../../../../lib/volumes";
import { getDockerForServer } from "../../../../services/docker-factory";

import type { DockerService } from "../../../../services/docker";
import type { DockerServiceI } from "../../../../services/docker-factory";
import type { ContainerStats } from "../../../../shared/domain/container-stats";
import type {
  ApplicationRef,
  ApplicationRuntime,
  ContainerInstance,
  RunSpec,
} from "../../domain/application-runtime";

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

  async run({ application, image, deploymentId, domains, environment }: RunSpec): Promise<string> {
    const app = application.toState();
    const docker = await dockerOn(app.serverId);
    const volumes = await this.volumesFor(docker, app.name, image, app.volumes ?? []);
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
        "deploykit.rollback": "true",
      },
      skipPull: true,
      cpuMillicores: app.cpuLimit ?? undefined,
      memoryMb: app.memoryLimit ?? undefined,
    };

    // With domains Traefik routes to it; without, it publishes its own port.
    return domains.length > 0
      ? docker.deployApp({
          ...common,
          port: app.port ?? 3000,
          domains: domains.map(({ domain, https, port }) => ({ domain, https, port })),
          replicas: Math.max(1, app.replicas),
        })
      : docker.createAndStart({
          ...common,
          networkName: "deploykit-network",
          ports: app.port ? [{ host: app.port, container: app.port }] : [],
        });
  }

  async canScale(serverId: string | null): Promise<boolean> {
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
   * Reattaches the same named volumes the deploy worker maps for the paths an
   * image declares, instead of leaving that data behind in anonymous ones.
   */
  private async volumesFor(
    docker: DockerServiceI,
    appName: string,
    image: string,
    configured: string[],
  ): Promise<string[]> {
    try {
      const declared = await docker.getImageVolumes(image);
      return [...configured, ...autoMapImageVolumes(appName, declared, configured)];
    } catch {
      return configured; // Advisory: run with the configured ones only.
    }
  }
}
