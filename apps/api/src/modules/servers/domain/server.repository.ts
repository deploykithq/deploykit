import type { Server } from "./server.entity";

/** Port: where servers are kept. */
export interface ServerRepository {
  findById(id: string): Promise<Server | null>;
  findLocal(): Promise<Server | null>;
  save(server: Server): Promise<void>;
  /** How many applications, databases and stacks are deployed to it. */
  countDeployed(id: string): Promise<number>;
  /** What was deployed to it stays, without a server. */
  delete(id: string): Promise<void>;
}
