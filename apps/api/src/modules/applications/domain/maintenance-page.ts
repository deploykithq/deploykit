import type { ApplicationRef } from "./application-runtime";
import type { Application } from "./application.entity";
import type { Domain } from "./domain";

/** Port: the page that answers for a closed application. */
export interface MaintenancePage {
  show(application: Application, domains: Domain[]): Promise<void>;
  hide(application: ApplicationRef): Promise<void>;
  /** Brings the page in line with the domains, if the application is closed. */
  sync(application: Application, domains: Domain[]): Promise<void>;
}
