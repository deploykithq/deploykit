import { asc, eq } from "drizzle-orm";

import { composeDomains } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { StackDomain } from "@/modules/compose/domain/stack-domain";
import type { StackDomainRepository } from "@/modules/compose/domain/stack-domain.repository";

/** A domain has no behaviour, so its row is the domain object. */
export class DrizzleStackDomainRepository implements StackDomainRepository {
  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<StackDomain | null> {
    const row = await this.db.query.composeDomains.findFirst({ where: eq(composeDomains.id, id) });
    return row ?? null;
  }

  listOf(stackId: string): Promise<StackDomain[]> {
    return this.db.query.composeDomains.findMany({
      where: eq(composeDomains.composeServiceId, stackId),
      orderBy: [asc(composeDomains.createdAt)],
    });
  }

  async add(domains: StackDomain[]): Promise<void> {
    if (domains.length > 0) await this.db.insert(composeDomains).values(domains);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(composeDomains).where(eq(composeDomains.id, id));
  }
}
