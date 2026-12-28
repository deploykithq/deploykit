import { emitToViewers } from "@/shared/infrastructure/realtime/socket";
import { notify } from "@/modules/notifications/notifications.api";

import type { AlertNews } from "@/modules/monitoring/domain/alerts";

export const notifierAlertNews: AlertNews = {
  async raised({ channel, channelConfig, threshold, operator }, { id, ...alert }) {
    await notify(channel, channelConfig, { ...alert, eventId: id, threshold, operator }).catch(
      (err: Error) =>
        console.error(`[metrics] Notification failed for rule ${alert.ruleId}:`, err.message),
    );
  },

  async resolved({ serviceId, metric }, eventId) {
    await emitToViewers(serviceId, "alert:resolved", { eventId, serviceId, metric });
  },
};
