import { eq } from "drizzle-orm";

import { domains } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { Domain } from "@/modules/applications/domain/domain";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";

/** A domain has no behaviour, so its row is the domain object. */
export class DrizzleDomainRepository implements DomainRepository {
  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Domain | null> {
    return (await this.db.query.domains.findFirst({ where: eq(domains.id, id) })) ?? null;
  }

  listByApplication(applicationId: string): Promise<Domain[]> {
    return this.db.query.domains.findMany({ where: eq(domains.applicationId, applicationId) });
  }

  async add(domain: Domain): Promise<void> {
    await this.db.insert(domains).values(domain);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(domains).where(eq(domains.id, id));
  }
}
