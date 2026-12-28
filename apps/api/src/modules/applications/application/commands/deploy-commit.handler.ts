import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { Commit } from "@/modules/applications/domain/deployment.entity";
import type { CommitDeployer } from "@/modules/applications/application/commit-deployer";

/** For webhooks, which decide themselves who may ask for it. */
export class DeployCommitHandler {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly deployer: CommitDeployer,
  ) {}

  async execute(applicationId: string, commit: Commit): Promise<void> {
    const application = await this.applications.findById(applicationId);
    // Else it was deleted since the webhook looked.
    if (application) await this.deployer.deploy(application, commit, "Queued");
  }
}
