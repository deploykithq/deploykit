import { remoteConnectionOf } from "@/shared/infrastructure/ssh/server-connection";
import { localComposeRunner } from "./local-compose-runner";
import { RemoteComposeRunner } from "./remote-compose-runner";

import type { ComposeRunnerI } from "./compose-runner";

/** The `docker compose` of a server; without one, of this machine. */
export const getComposeRunnerForServer = async (
  serverId?: string | null,
): Promise<{ runner: ComposeRunnerI; isRemote: boolean }> => {
  const connection = await remoteConnectionOf(serverId);
  return connection
    ? { runner: new RemoteComposeRunner(connection), isRemote: true }
    : { runner: localComposeRunner, isRemote: false };
};
