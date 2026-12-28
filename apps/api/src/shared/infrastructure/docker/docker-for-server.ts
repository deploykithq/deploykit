import { remoteConnectionOf } from "@/shared/infrastructure/ssh/server-connection";
import { localDocker } from "./local-docker";
import { RemoteDocker } from "./remote-docker";

import type { LocalDocker } from "./local-docker";

/** Looking at `isRemote` tells which of the two it is, and all it can do. */
export type DockerForServer =
  { docker: LocalDocker; isRemote: false } | { docker: RemoteDocker; isRemote: true };

/** The Docker of a server; without one, of this machine. */
export const getDockerForServer = async (serverId?: string | null): Promise<DockerForServer> => {
  const connection = await remoteConnectionOf(serverId);
  return connection
    ? { docker: new RemoteDocker(connection), isRemote: true }
    : { docker: localDocker, isRemote: false };
};
