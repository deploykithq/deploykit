import { findApp } from "@/modules/github/application/find-app";

import type { GithubApi } from "@/modules/github/domain/github-api";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";
import type { InstallationRepository } from "@/modules/github/domain/installation.repository";
import type { GithubAudit } from "@/modules/github/application/github-audit";
import type { SyncInstallationsCommand } from "./sync-installations.command";

/** Makes ours the same as GitHub's, for when a webhook was missed. */
export class SyncInstallationsHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly installations: InstallationRepository,
    private readonly api: GithubApi,
    private readonly audit: GithubAudit,
  ) {}

  async execute({
    actor,
    appId,
  }: SyncInstallationsCommand): Promise<{ found: number; removed: number }> {
    const app = await findApp(this.apps, appId);
    const found = await this.api.installationsOf(app);
    for (const facts of found) await this.installations.put(app.id, facts);

    const numbers = new Set(found.map((facts) => facts.installationId));
    const gone = (await this.installations.list()).filter(
      (one) => one.githubAppId === app.id && !numbers.has(one.installationId),
    );
    for (const { id } of gone) await this.installations.delete(id);

    const result = { found: found.length, removed: gone.length };
    await this.audit.record(actor, {
      action: "github_app.sync",
      resourceType: "github_app",
      resourceId: app.id,
      resourceName: app.name,
      metadata: { ...result },
    });
    return result;
  }
}
