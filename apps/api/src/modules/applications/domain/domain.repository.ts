import type { Domain } from "./domain";

export interface DomainRepository {
  findById(id: string): Promise<Domain | null>;
  listByApplication(applicationId: string): Promise<Domain[]>;
  add(domain: Domain): Promise<void>;
  delete(id: string): Promise<void>;
}
