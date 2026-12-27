import { and, eq } from "drizzle-orm";

import { applications } from "@/db/schema/index";

import type { SQL } from "drizzle-orm";
import type { DB } from "@/db/index";
import type { Deployable } from "@/modules/webhooks/domain/deployable";
import type { Deployables } from "@/modules/webhooks/domain/deployables";

export class DrizzleDeployables implements Deployables {
  constructor(private readonly db: DB) {}

  onBranch(branch: string): Promise<Deployable[]> {
    return this.find(eq(applications.branch, branch));
  }

  withPreviews(): Promise<Deployable[]> {
    return this.find(eq(applications.previewEnabled, true));
  }

  private find(where: SQL): Promise<Deployable[]> {
    return this.db.query.applications.findMany({
      where: and(where, eq(applications.isPreview, false)),
      columns: {
        id: true,
        repositoryUrl: true,
        githubInstallationId: true,
        githubRepoId: true,
        webhookSecret: true,
      },
    });
  }
}
