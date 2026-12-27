import { existsSync } from "fs";
import { createConnection } from "net";

import { docker } from "../../../../shared/infrastructure/docker/docker-daemon";
import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";

import type { RemoteDocker } from "../../../../shared/infrastructure/docker/remote-docker";
import type { ContainerPort, HealthProbe } from "../../domain/health-check";

const NETWORK = "deploykit-network";

/** On the server it is on, or null if that is this one. */
const remoteOf = async (serverId: string | null): Promise<RemoteDocker | null> => {
  const { docker: service, isRemote } = await getDockerForServer(serverId);
  return isRemote ? service : null;
};

/**
 * Inside a container `localhost` is the API itself, so the other one is asked
 * at its own address. Outside, on a developer's machine, Docker may not let us
 * reach that, but what it publishes is on `localhost`.
 */
const localHostOf = async ({ containerId, isPublished }: ContainerPort): Promise<string> => {
  if (isPublished && !existsSync("/.dockerenv")) return "localhost";
  const { NetworkSettings } = await docker.getContainer(containerId).inspect();
  const address = NetworkSettings?.Networks?.[NETWORK]?.IPAddress;
  // Between one crash and the next it has none.
  if (!address) throw new Error("The container is not running");
  return address;
};

const connect = (host: string, port: number, timeoutMs: number): Promise<void> =>
  new Promise((resolve, reject) => {
    const socket = createConnection({ host, port, timeout: timeoutMs });
    const end = (settle: () => void) => {
      socket.destroy();
      settle();
    };
    socket.on("connect", () => end(resolve));
    socket.on("error", (err) => end(() => reject(err)));
    socket.on("timeout", () =>
      end(() => reject(new Error(`TCP connect timed out after ${timeoutMs}ms`))),
    );
  });

const request = async (url: string, timeoutMs: number): Promise<number> => {
  const signal = AbortSignal.timeout(timeoutMs);
  return (await fetch(url, { signal, redirect: "manual" })).status;
};

export const networkHealthProbe: HealthProbe = {
  request,

  async requestContainer(container, path, timeoutMs) {
    const host = (await remoteOf(container.serverId))?.host ?? (await localHostOf(container));
    return request(`http://${host}:${container.port}${path}`, timeoutMs);
  },

  async connect(container, timeoutMs) {
    const remote = await remoteOf(container.serverId);
    if (remote) return remote.connectTo(container.containerId, container.port, timeoutMs);
    return connect(await localHostOf(container), container.port, timeoutMs);
  },
};
