import { emitDeployStatus, emitServiceStatus } from "@/shared/infrastructure/realtime/socket";

import type { StatusEvents } from "@/modules/applications/domain/status-events";

export const socketStatusEvents: StatusEvents = {
  applicationChanged: emitServiceStatus,
  deploymentChanged: emitDeployStatus,
};
