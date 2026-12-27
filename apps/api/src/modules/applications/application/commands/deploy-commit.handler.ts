import type { ApplicationRepository } from "../../domain/application.repository";
import type { Commit } from "../../domain/deployment.entity";
import type { CommitDeployer } from "../commit-deployer";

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
