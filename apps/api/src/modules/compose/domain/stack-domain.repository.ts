import type { StackDomain } from "./stack-domain";

export interface StackDomainRepository {
  findById(id: string): Promise<StackDomain | null>;
  listOf(stackId: string): Promise<StackDomain[]>;
  add(domains: StackDomain[]): Promise<void>;
  delete(id: string): Promise<void>;
}
