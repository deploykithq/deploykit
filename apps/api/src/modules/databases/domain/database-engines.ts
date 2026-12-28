import type { DatabaseType } from "./database.entity";

/** Port: the engines DeployKit can run. */
export interface DatabaseEngines {
  defaultsOf(type: DatabaseType): { port: number; version: string };
}
