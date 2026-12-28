import { asc, eq } from "drizzle-orm";

import { githubInstallations } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { Installation, InstallationFacts } from "@/modules/github/domain/installation";
import type { InstallationRepository } from "@/modules/github/domain/installation.repository";

export class DrizzleInstallationRepository implements InstallationRepository {
  constructor(private readonly db: DB) {}

  list(): Promise<Installation[]> {
    return this.db.query.githubInstallations.findMany({
      orderBy: [asc(githubInstallations.accountLogin)],
    });
  }

  async findById(id: string): Promise<Installation | null> {
    const row = await this.db.query.githubInstallations.findFirst({
      where: eq(githubInstallations.id, id),
    });
    return row ?? null;
  }

  async put(githubAppId: string, facts: InstallationFacts): Promise<Installation> {
    const values = { ...facts, githubAppId, updatedAt: new Date() };
    const [row] = await this.db
      .insert(githubInstallations)
      .values(values)
      .onConflictDoUpdate({
        target: [githubInstallations.githubAppId, githubInstallations.installationId],
        set: values,
      })
      .returning();
    return row!;
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(githubInstallations).where(eq(githubInstallations.id, id));
  }

  async deleteByNumber(installationId: number): Promise<void> {
    await this.db
      .delete(githubInstallations)
      .where(eq(githubInstallations.installationId, installationId));
  }
}
