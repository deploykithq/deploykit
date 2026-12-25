import { eq } from "drizzle-orm";
import { db } from "../db/index";
import { servers } from "../db/schema/index";
import { DockerService } from "./docker";
import { RemoteDockerService } from "./remote-docker";
import { resolveSshOpts } from "./ssh-key-resolver";
import {
  localComposeRunner,
  RemoteComposeRunner,
  type ComposeRunnerI,
} from "./compose-runner";

import type { OneOffSpecI } from "./task-runner";
import type { ContainerExecOptsI } from "./container-exec";
import type { OneOffResultI } from "./docker";

// Shared local instance
const localDocker = new DockerService();

/**
 * Common interface for both local and remote Docker operations.
 * Both DockerService and RemoteDockerService implement these methods.
 */
export interface DockerServiceI {
  pullImage(imageName: string): Promise<void>;
  buildImage(
    contextPath: string,
    tag: string,
    dockerfilePath?: string,
    onProgress?: (log: string) => void,
  ): Promise<void>;
  createAndStart(opts: {
    name: string;
    image: string;
    env?: string[];
    ports?: Array<{ host: number; container: number; protocol?: "tcp" | "udp" }>;
    volumes?: string[];
    networkName?: string;
    labels?: Record<string, string>;
    command?: string[];
    restartPolicy?: string;
    skipPull?: boolean;
    cpuMillicores?: number;
    memoryMb?: number;
    openStdin?: boolean;
    stopSignal?: string;
    stopTimeout?: number;
    securityOpt?: string[];
    capDrop?: string[];
    pidsLimit?: number;
    exclusiveNetwork?: boolean;
  }): Promise<string>;
  deployApp(opts: {
    name: string;
    image: string;
    env: string[];
    port: number;
    domains: Array<{ domain: string; https: boolean; port: number }>;
    labels?: Record<string, string>;
    volumes?: string[];
    skipPull?: boolean;
    replicas?: number;
    cpuMillicores?: number;
    memoryMb?: number;
  }): Promise<string>;
  getContainerMounts(containerId: string): Promise<
    Array<{
      source: string;
      destination: string;
      name?: string;
      rw: boolean;
    }>
  >;
  getImageVolumes(imageTag: string): Promise<string[]>;
  start(containerId: string): Promise<void>;
  stop(containerId: string): Promise<void>;
  stopAndRemove(containerId: string): Promise<void>;
  restart(containerId: string): Promise<void>;
  listServiceContainers(
    serviceId: string,
  ): Promise<Array<{ id: string; name: string; state: string }>>;
  startServiceContainers(serviceId: string): Promise<void>;
  stopServiceContainers(serviceId: string): Promise<void>;
  removeServiceContainers(serviceId: string): Promise<void>;
  scaleService(serviceId: string, target: number): Promise<number>;
  getLogs(containerId: string, tail?: number): Promise<string>;
  getStats(containerId: string): Promise<{
    cpu: number;
    memory: { used: number; total: number; percent: number };
    network: { rx: number; tx: number };
  } | null>;
  /** Null when it never started. Changes every time it does. */
  getStartedAt(containerId: string): Promise<string | null>;
  /** Rejects with what it printed to stderr unless it exits with 0. */
  execInContainer(containerId: string, argv: string[], opts: ContainerExecOptsI): Promise<void>;
  runOneOff(
    spec: OneOffSpecI,
    onLog: (chunk: string) => void,
  ): Promise<OneOffResultI>;
}

/**
 * Returns the appropriate Docker service for a given server ID.
 * - null / undefined / local server → local DockerService (dockerode)
 * - remote server → RemoteDockerService (SSH)
 */
const getDockerForServer = async (
  serverId?: string | null,
): Promise<{ docker: DockerServiceI; isRemote: boolean }> => {
  if (!serverId) {
    return { docker: localDocker, isRemote: false };
  }

  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });

  if (!server || server.isLocal) {
    return { docker: localDocker, isRemote: false };
  }

  const remote = new RemoteDockerService(await resolveSshOpts(server));

  return { docker: remote, isRemote: true };
};

/**
 * Shorthand: get a RemoteDockerService for a specific server.
 * Throws if server not found or is local.
 */
const getRemoteDocker = async (
  serverId: string,
): Promise<RemoteDockerService> => {
  const { docker, isRemote } = await getDockerForServer(serverId);
  if (!isRemote) {
    throw new Error("Server is local — use local DockerService");
  }
  return docker as RemoteDockerService;
};

/**
 * The `docker compose` runner for a server.
 *
 * Same local/remote split as `getDockerForServer`, kept beside it so both
 * resolve a server the same way — a stack and an application deployed to the
 * same server must agree on which host they mean.
 */
const getComposeRunnerForServer = async (
  serverId?: string | null,
): Promise<{ runner: ComposeRunnerI; isRemote: boolean }> => {
  if (!serverId) return { runner: localComposeRunner, isRemote: false };

  const server = await db.query.servers.findFirst({
    where: eq(servers.id, serverId),
  });

  if (!server || server.isLocal) {
    return { runner: localComposeRunner, isRemote: false };
  }

  return {
    runner: new RemoteComposeRunner(await resolveSshOpts(server)),
    isRemote: true,
  };
};

export { getDockerForServer, getRemoteDocker, getComposeRunnerForServer };
