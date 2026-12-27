import { and, eq } from "drizzle-orm";

import { applications } from "../../../../db/schema/index";
import { changedFields } from "../../../../shared/infrastructure/changed-fields";
import { Application } from "../../domain/application.entity";

import type { DB } from "../../../../db/index";
import type { ApplicationT } from "../../../../db/schema/index";
import type { ApplicationRepository } from "../../domain/application.repository";

export class DrizzleApplicationRepository implements ApplicationRepository {
  /** Each application's row as last read or written, so `save` writes only changes. */
  private readonly stored = new WeakMap<Application, ApplicationT>();

  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Application | null> {
    const row = await this.db.query.applications.findFirst({ where: eq(applications.id, id) });
    return row ? this.toDomain(row) : null;
  }

  async findPreviewsOf(parentId: string): Promise<Application[]> {
    const rows = await this.db.query.applications.findMany({
      where: and(eq(applications.parentApplicationId, parentId), eq(applications.isPreview, true)),
    });
    return rows.map((row) => this.toDomain(row));
  }

  async findAutoscaled(): Promise<Application[]> {
    const rows = await this.db.query.applications.findMany({
      where: and(eq(applications.autoscaleEnabled, true), eq(applications.status, "running")),
    });
    return rows.map((row) => this.toDomain(row));
  }

  async save(application: Application): Promise<void> {
    const row = this.toOrm(application);
    const before = this.stored.get(application);
    if (before) {
      const updated = await this.db
        .update(applications)
        .set(changedFields(before, row))
        .where(eq(applications.id, application.id))
        .returning({ id: applications.id });
      if (updated.length === 0) throw new Error(`Application ${application.id} does not exist`);
    } else {
      await this.db.insert(applications).values(row);
    }
    this.stored.set(application, row);
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(applications).where(eq(applications.id, id));
  }

  private toDomain(row: ApplicationT): Application {
    const application = new Application(row);
    this.stored.set(application, this.toOrm(application));
    return application;
  }

  /** Same names on both sides. A column the entity lacks is a type error here. */
  private toOrm(application: Application): ApplicationT {
    return application.toState();
  }
}
