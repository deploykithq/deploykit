import { Application } from "@/modules/applications/domain/application.entity";
import { createDomain } from "@/modules/applications/domain/domain";

import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { CommitReports } from "@/modules/applications/domain/commit-reports";
import type { Commit } from "@/modules/applications/domain/deployment.entity";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { CommitDeployer } from "@/modules/applications/application/commit-deployer";

export interface PullRequest {
  number: number;
  branch: string;
  commit: Commit;
}

/** For webhooks: deploys a pull request next to the application, as another one. */
export class OpenPreviewHandler {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly domains: DomainRepository,
    private readonly deployer: CommitDeployer,
    private readonly reports: CommitReports,
  ) {}

  async execute(parentId: string, { number, branch, commit }: PullRequest): Promise<void> {
    const parent = await this.applications.findById(parentId);
    if (!parent) return;

    const previews = await this.applications.findPreviewsOf(parentId);
    let preview = previews.find((one) => one.previewNumber === number);
    if (preview) {
      preview.followPreviewBranch(branch);
      await this.applications.save(preview);
    } else {
      preview = Application.previewOf(parent, number, branch);
      await this.applications.save(preview);
      await this.addDomain(preview, parent);
    }
    await this.deployer.deploy(preview, commit, "Building preview");
    this.reports.previewDeploying(preview.id, commit.hash);
  }

  private async addDomain(preview: Application, parent: Application): Promise<void> {
    const { previewDomain, port } = parent.toState();
    if (!previewDomain) return;
    await this.domains.add(
      createDomain({
        applicationId: preview.id,
        domain: `pr-${preview.previewNumber}.${previewDomain}`,
        port: port || 3000,
        // A wildcard certificate would take a DNS challenge.
        https: false,
      }),
    );
  }
}
