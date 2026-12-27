import type { ContainerStats } from "../../../shared/domain/container-stats";
import type { Application } from "./application.entity";
import type { Domain } from "./domain";
import type { Print } from "./print";

/** Where an application runs. A null server is the local one. */
export interface ApplicationRef {
  id: string;
  serverId: string | null;
}

export interface ContainerInstance {
  id: string;
  name: string;
  state: string;
}

export interface RunSpec {
  application: Application;
  image: string;
  deploymentId: string;
  domains: Domain[];
  environment: Record<string, string>;
}

export interface DeploySpec extends RunSpec {
  commitHash: string | null;
  mayPull: boolean;
  print: Print;
}

/** Port: the containers of an application, on whichever server it runs. */
export interface ApplicationRuntime {
  /** Every replica. */
  start(application: ApplicationRef): Promise<void>;
  stop(application: ApplicationRef): Promise<void>;
  remove(application: ApplicationRef): Promise<void>;
  removeContainer(serverId: string | null, containerId: string): Promise<void>;

  /** True only if the image is known to be gone; a remote server is not asked. */
  isImageGone(serverId: string | null, image: string): Promise<boolean>;
  pull(serverId: string | null, image: string): Promise<void>;
  /**
   * Runs the image a deployment got ready, and makes sure its volumes are
   * there: without them its data would be lost with the container. Returns the
   * id of the main container.
   */
  deploy(spec: DeploySpec): Promise<string>;
  /** Runs an image already on the server. Returns the id of the main container. */
  run(spec: RunSpec): Promise<string>;

  /** A remote server cannot scale, nor its images be scanned. */
  isLocal(serverId: string | null): Promise<boolean>;
  /** Adds copies of what is running, or takes the last ones away. */
  scale(application: ApplicationRef, replicas: number): Promise<void>;

  logs(serverId: string | null, containerId: string, tail: number): Promise<string>;
  stats(serverId: string | null, containerId: string): Promise<ContainerStats | null>;
  instances(application: ApplicationRef): Promise<ContainerInstance[]>;
}
