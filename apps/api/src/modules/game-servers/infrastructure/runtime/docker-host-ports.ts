import {
  collectUsedPorts,
  describeConflicts,
  resolvePortPlan,
} from "@/modules/game-servers/infrastructure/containers/game-ports";
import { LOCAL_SERVER_KEY } from "@/modules/game-servers/infrastructure/containers/game-server";
import { DomainError } from "@/shared/domain/errors";

import type { GameSpecT } from "@deploykit/shared";
import type { HostPorts } from "@/modules/game-servers/domain/host-ports";

export const dockerHostPorts: HostPorts = {
  async allocate(game, chosen, serverId) {
    const used = await collectUsedPorts(LOCAL_SERVER_KEY, serverId);
    const { plan, conflicts } = resolvePortPlan((game as GameSpecT).ports, chosen, used);
    if (conflicts.length > 0) throw new DomainError("CONFLICT", describeConflicts(conflicts));
    return plan.map(({ name, protocol, container, host }) => ({
      name,
      protocol,
      containerPort: container,
      hostPort: host,
    }));
  },
};
