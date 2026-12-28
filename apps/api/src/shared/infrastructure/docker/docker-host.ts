import type { ContainerExecOptsI } from "./container-exec";
import type { OneOffResultI, OneOffSpecI } from "./one-off";

/** What a container is made of. */
export interface ContainerSpec {
  name: string;
  image: string;
  env?: string[];
  ports?: { host: number; container: number; protocol?: "tcp" | "udp" }[];
  volumes?: string[];
  networkName?: string;
  labels?: Record<string, string>;
  command?: string[];
  restartPolicy?: string;
  /** For an image that was built there: nobody else has it. */
  skipPull?: boolean;
  /** 1000 are one core. */
  cpuMillicores?: number;
  memoryMb?: number;
  /**
   * Keep stdin open (without a TTY) so a process console can be written to
   * through `docker attach`. A TTY would turn the log stream into raw output,
   * which every log reader here demultiplexes as framed stdout/stderr.
   */
  openStdin?: boolean;
  stopSignal?: string;
  /** Seconds `docker stop` waits before SIGKILL. */
  stopTimeout?: number;
  securityOpt?: string[];
  capDrop?: string[];
  pidsLimit?: number;
  /** Attach to networkName only, instead of Docker's default bridge plus it. */
  exclusiveNetwork?: boolean;
}

/** An application behind Traefik, in as many containers as it is told. */
export interface AppSpec {
  name: string;
  image: string;
  env: string[];
  port: number;
  domains: { domain: string; https: boolean; port: number }[];
  labels?: Record<string, string>;
  volumes?: string[];
  skipPull?: boolean;
  replicas?: number;
  cpuMillicores?: number;
  memoryMb?: number;
}

export interface ServiceContainer {
  id: string;
  name: string;
  /** running | exited | created | ... */
  state: string;
}

export interface ContainerMount {
  source: string;
  destination: string;
  name?: string;
  rw: boolean;
}

export interface ContainerUsage {
  cpu: number;
  memory: { used: number; total: number; percent: number };
  network: { rx: number; tx: number };
}

/** The containers of a machine. */
export interface ContainerHost {
  /** In the place of the one with its name. Nothing is removed if there is no image. */
  createAndStart(spec: ContainerSpec): Promise<string>;
  /** In the place of every container of the service. Returns the first one. */
  deployApp(spec: AppSpec): Promise<string>;
  start(containerId: string): Promise<void>;
  stop(containerId: string): Promise<void>;
  stopAndRemove(containerId: string): Promise<void>;

  /** By the `deploykit.service` label, sorted by name. */
  listServiceContainers(serviceId: string): Promise<ServiceContainer[]>;
  startServiceContainers(serviceId: string): Promise<void>;
  stopServiceContainers(serviceId: string): Promise<void>;
  removeServiceContainers(serviceId: string): Promise<void>;

  /** What it really has, whatever it was asked to have. */
  getContainerMounts(containerId: string): Promise<ContainerMount[]>;
  getLogs(containerId: string, tail?: number): Promise<string>;
  /** Null if it cannot be measured. */
  getStats(containerId: string): Promise<ContainerUsage | null>;
  /** Null when it never started. Changes every time it does. */
  getStartedAt(containerId: string): Promise<string | null>;
  /** Rejects with what it printed to stderr unless it exits with 0. */
  execInContainer(containerId: string, argv: string[], opts: ContainerExecOptsI): Promise<void>;
}

/** The images of a machine. */
export interface ImageHost {
  hasImage(image: string): Promise<boolean>;
  pullImage(image: string): Promise<void>;
  /** Downloads it if it is missing; one that nobody else has, it rejects. */
  prepareImage(image: string, opts: { skipPull?: boolean }): Promise<void>;
  /**
   * Container paths the image declares via `VOLUME`. Each of these gets a
   * fresh anonymous volume on every container recreation unless a bind covers
   * it — callers attach deterministic named volumes instead.
   */
  getImageVolumes(image: string): Promise<string[]>;
}

/**
 * Runs a command in a container of its own, which is gone afterwards along with
 * the anonymous volumes its image declares. Only these: those of any other
 * container may hold somebody's data.
 */
export interface OneOffRunner {
  runOneOff(spec: OneOffSpecI, onLog: (chunk: string) => void): Promise<OneOffResultI>;
  /** For one that was left running. */
  removeOneOff(name: string): Promise<void>;
}

/** Docker on a machine, this one or another: both do all of it alike. */
export interface DockerHost extends ContainerHost, ImageHost, OneOffRunner {}
