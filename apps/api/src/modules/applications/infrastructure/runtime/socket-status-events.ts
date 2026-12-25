import { emitDeployStatus, emitServiceStatus } from "../../../../lib/socket";

import type { StatusEvents } from "../../domain/status-events";

export const socketStatusEvents: StatusEvents = {
  applicationChanged: emitServiceStatus,
  deploymentChanged: emitDeployStatus,
};
