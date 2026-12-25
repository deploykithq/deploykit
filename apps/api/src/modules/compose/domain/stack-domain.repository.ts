import type { StackDomain } from "./stack-domain";

export interface StackDomainRepository {
  findById(id: string): Promise<StackDomain | null>;
  add(domains: StackDomain[]): Promise<void>;
  delete(id: string): Promise<void>;
}
