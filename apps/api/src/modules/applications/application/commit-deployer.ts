import { Deployment } from "@/modules/applications/domain/deployment.entity";

import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { CommitReports } from "@/modules/applications/domain/commit-reports";
import type { Commit } from "@/modules/applications/domain/deployment.entity";
import type { DeploymentQueue } from "@/modules/applications/domain/deployment-queue";
import type { DeploymentRepository } from "@/modules/applications/domain/deployment.repository";

/**
 * Queues the deployment of a commit, even if another is under way: it waits
 * its turn, since nobody is there to try again later.
 */
export class CommitDeployer {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly deployments: DeploymentRepository,
    private readonly queue: DeploymentQueue,
    private readonly reports: CommitReports,
  ) {}

  async deploy(application: Application, commit: Commit, description: string): Promise<void> {
    const deployment = Deployment.ofCommit(application.id, commit);
    await this.deployments.save(deployment);
    application.changeStatus("building");
    await this.applications.save(application);
    await this.queue.add({ deploymentId: deployment.id, applicationId: application.id });
    // Now rather than when it starts: a busy queue would leave the commit
    // without a word.
    this.reports.queued(deployment.id, description);
  }
}
