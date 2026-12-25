import {
  disableMaintenance,
  enableMaintenance,
  syncMaintenance,
} from "../../../../services/maintenance";

import type { ApplicationRef } from "../../domain/application-runtime";
import type { Application } from "../../domain/application.entity";
import type { Domain } from "../../domain/domain";
import type { MaintenancePage } from "../../domain/maintenance-page";

export class TraefikMaintenancePage implements MaintenancePage {
  show(application: Application, domains: Domain[]): Promise<void> {
    return enableMaintenance(application.toState(), domains);
  }

  hide({ id, serverId }: ApplicationRef): Promise<void> {
    return disableMaintenance({ id, serverId });
  }

  sync(application: Application, domains: Domain[]): Promise<void> {
    return syncMaintenance(application.toState(), domains);
  }
}
