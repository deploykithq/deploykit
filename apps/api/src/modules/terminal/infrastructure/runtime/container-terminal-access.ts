import { docker } from "@/shared/infrastructure/docker/docker-daemon";
import { userOfAccessToken } from "@/modules/accounts/accounts.api";
import { TerminalRefused } from "@/modules/terminal/domain/terminal-access";
import { terminalAccess } from "./terminal-role";

import type { TerminalAccess } from "@/modules/terminal/domain/terminal-access";

/** Both roles: operator on the instance, and on the project that owns the container. */
export const containerTerminalAccess: TerminalAccess = {
  async check(token, container) {
    const user = await userOfAccessToken(token);
    if (!user || (user.role !== "admin" && user.role !== "operator")) {
      throw new TerminalRefused("Unauthorized — operator or admin role required");
    }
    const info = await docker
      .getContainer(container)
      .inspect()
      .catch(() => null);
    const access = info && (await terminalAccess(user, info.Config?.Labels ?? {}, info.Id));
    if (access === "forbidden") {
      throw new TerminalRefused("Unauthorized — operator role on this project required");
    }
    if (!info || access !== "ok") throw new TerminalRefused("Container not found");
    if (!info.State?.Running) throw new TerminalRefused("Container is not running");
    // Never what was asked for, which could be a name and change hands.
    return info.Id;
  },
};
