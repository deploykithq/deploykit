import { count, eq } from "drizzle-orm";

import { applications, githubApps, githubInstallations } from "@/db/schema/index";
import {
  getGitHubAppByAppId,
  getGitHubAppById,
  invalidateGitHubApp,
  listGitHubApps,
} from "@/modules/github/infrastructure/runtime/github-app";

import type { DB } from "@/db/index";
import type { GithubApp } from "@/modules/github/domain/github-app";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";

/** Reads through the short-lived cache that deployments use, and clears it. */
export class DrizzleGithubAppRepository implements GithubAppRepository {
  constructor(private readonly db: DB) {}

  list(): Promise<GithubApp[]> {
    return listGitHubApps();
  }

  findById(id: string): Promise<GithubApp | null> {
    return getGitHubAppById(id);
  }

  findByAppId(appId: number): Promise<GithubApp | null> {
    return getGitHubAppByAppId(appId);
  }

  async countApplications(id: string): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(applications)
      .innerJoin(githubInstallations, eq(applications.githubInstallationId, githubInstallations.id))
      .where(eq(githubInstallations.githubAppId, id));
    return row!.value;
  }

  async add(app: GithubApp): Promise<void> {
    await this.db.insert(githubApps).values(app);
    invalidateGitHubApp();
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(githubApps).where(eq(githubApps.id, id));
    invalidateGitHubApp();
  }
}
