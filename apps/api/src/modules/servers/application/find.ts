import { DomainError } from "../../../shared/domain/errors";

import type { Server } from "../domain/server.entity";
import type { ServerRepository } from "../domain/server.repository";
import type { SshKey } from "../domain/ssh-key.entity";
import type { SshKeyRepository } from "../domain/ssh-key.repository";

export const serverNotFound = () => new DomainError("NOT_FOUND", "Server not found");
export const sshKeyNotFound = () => new DomainError("NOT_FOUND", "SSH key not found");

export const findServer = async (servers: ServerRepository, id: string): Promise<Server> => {
  const server = await servers.findById(id);
  if (!server) throw serverNotFound();
  return server;
};

export const findSshKey = async (keys: SshKeyRepository, id: string): Promise<SshKey> => {
  const key = await keys.findById(id);
  if (!key) throw sshKeyNotFound();
  return key;
};
