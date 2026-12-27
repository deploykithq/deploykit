import { docker } from "../../../../shared/infrastructure/docker/docker-daemon";
import { resolveSshOpts } from "../../../../shared/infrastructure/ssh/server-connection";
import { sshTestConnection } from "../../../../shared/infrastructure/ssh/ssh-client";
import { sshDockerHealthCheck, sshGetServerInfo, sshInstallDocker } from "./remote-machine";

import type { Server, ServerHealth } from "../../domain/server.entity";
import type { ServerHost } from "../../domain/server-host";

const inspectLocal = async (): Promise<ServerHealth> => {
  try {
    await docker.ping();
    return { status: "connected", dockerInstalled: true, dockerVersion: "local" };
  } catch {
    return { status: "error", dockerInstalled: false, error: "Docker not reachable" };
  }
};

const inspectRemote = async (server: Server): Promise<ServerHealth> => {
  const connection = await resolveSshOpts(server.toState());
  const found = await sshDockerHealthCheck(connection);
  if (!found.connected) return { status: "error", dockerInstalled: false, error: found.error };

  // Worth knowing with or without Docker.
  const { os, cpuCores, totalMemory, totalDisk } = await sshGetServerInfo(connection);
  const { dockerInstalled, dockerVersion, containers, images, error } = found;
  return {
    status: dockerInstalled && dockerVersion ? "connected" : "disconnected",
    dockerInstalled,
    dockerVersion,
    containers,
    images,
    cpuCores,
    totalMemory,
    totalDisk,
    os,
    error,
  };
};

export const sshServerHost: ServerHost = {
  testConnection: async (server) => sshTestConnection(await resolveSshOpts(server.toState())),
  inspect: (server) => (server.isLocal ? inspectLocal() : inspectRemote(server)),
  installDocker: async (server) => sshInstallDocker(await resolveSshOpts(server.toState())),
};
