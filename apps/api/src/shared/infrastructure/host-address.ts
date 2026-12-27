import { isIPv4 } from "net";

import { eq } from "drizzle-orm";

import { db } from "../../db/index";
import { servers } from "../../db/schema/index";

/** Public address of the host stacks run on, when we can determine it. */
export const resolveHostAddress = async (serverId?: string | null): Promise<string | null> => {
  if (serverId) {
    const server = await db.query.servers.findFirst({
      where: eq(servers.id, serverId),
      columns: { host: true, isLocal: true },
    });
    if (server && !server.isLocal && isIPv4(server.host)) return server.host;
  }

  // The local daemon's public address is not discoverable from inside the
  // container, so it has to be configured.
  const configured = process.env.PUBLIC_IP?.trim();
  return configured && isIPv4(configured) ? configured : null;
};
