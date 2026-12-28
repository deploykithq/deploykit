import type { Server, ServerHealth } from "./server.entity";

export interface ConnectionTest {
  success: boolean;
  error?: string;
}

export interface DockerInstallation {
  success: boolean;
  version?: string;
  error?: string;
}

/**
 * Port: the machine behind a server. What goes wrong there is in the result;
 * it only rejects if the server has no usable key.
 */
export interface ServerHost {
  /** For remote servers. */
  testConnection(server: Server): Promise<ConnectionTest>;
  inspect(server: Server): Promise<ServerHealth>;
  /** For remote servers. */
  installDocker(server: Server): Promise<DockerInstallation>;
}
