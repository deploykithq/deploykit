import { disableMaintenance, enableMaintenance, syncMaintenance } from "./maintenance";

import type { ApplicationRef } from "@/modules/applications/domain/application-runtime";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { Domain } from "@/modules/applications/domain/domain";
import type { MaintenancePage } from "@/modules/applications/domain/maintenance-page";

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
