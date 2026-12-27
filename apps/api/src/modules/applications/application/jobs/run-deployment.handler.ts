import { shortHash } from "@/shared/domain/built-image";

import type { DeployLock } from "@/shared/domain/deploy-lock";
import type { SecretBox } from "@/shared/domain/secret-box";
import type {
  ApplicationRuntime,
  RunSpec,
} from "@/modules/applications/domain/application-runtime";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { CommitReports } from "@/modules/applications/domain/commit-reports";
import type { Deployment } from "@/modules/applications/domain/deployment.entity";
import type { DeploymentRepository } from "@/modules/applications/domain/deployment.repository";
import type { DeploymentNews } from "@/modules/applications/domain/deployment-news";
import type { Domain } from "@/modules/applications/domain/domain";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { ImageScanner } from "@/modules/applications/domain/image-scanner";
import type { DeploymentLogs, Print } from "@/modules/applications/domain/print";
import type { SourceCode } from "@/modules/applications/domain/source-code";
import type { StatusEvents } from "@/modules/applications/domain/status-events";
import type { HealthChecker } from "./health-checker";

const RULE = "══════════════════════════════════════════════\n";

export interface DeploymentJob {
  applicationId: string;
  deploymentId: string;
  /** Instead of the application's own, only this time. */
  branch?: string;
}

/** What the steps of one deployment share. */
interface Progress {
  job: DeploymentJob;
  print: Print;
  deployment: Deployment | null;
  /** The one it was asked for; by the time it is cloned the branch may have moved on. */
  askedCommit: string | null;
  /** It failed, but what ran before is running again. */
  wentBack: boolean;
}

/** For the worker: carries out a deployment that was asked for. */
export class RunDeploymentHandler {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly deployments: DeploymentRepository,
    private readonly domains: DomainRepository,
    private readonly secrets: SecretBox,
    private readonly source: SourceCode,
    private readonly scanner: ImageScanner,
    private readonly runtime: ApplicationRuntime,
    private readonly health: HealthChecker,
    private readonly lock: DeployLock,
    private readonly logs: DeploymentLogs,
    private readonly events: StatusEvents,
    private readonly reports: CommitReports,
    private readonly news: DeploymentNews,
  ) {}

  async execute(job: DeploymentJob): Promise<void> {
    const { applicationId, deploymentId } = job;
    const print = this.logs.of(deploymentId);
    const progress: Progress = { job, print, deployment: null, askedCommit: null, wentBack: false };
    try {
      await this.lock.acquire(applicationId, deploymentId, () =>
        print(
          "Another deployment of this application is in progress — waiting for it to finish...\n",
        ),
      );
      await this.deploy(progress);
    } catch (err) {
      const message = (err instanceof Error && err.message) || String(err) || "Unknown error";
      await this.recordFailure(progress, message);
      throw err;
    } finally {
      await this.lock.release(applicationId, deploymentId);
    }
  }

  private async deploy(progress: Progress): Promise<void> {
    const { job, print } = progress;
    print("Loading application configuration...\n");
    const application = await this.applications.findById(job.applicationId);
    if (!application) throw new Error("Application not found");
    const deployment = await this.deployments.findById(job.deploymentId);
    if (!deployment) throw new Error("Deployment not found");
    progress.deployment = deployment;
    progress.askedCommit = deployment.commitHash;

    const isLocal = await this.runtime.isLocal(application.serverId);
    if (!isLocal) print("Deploying to remote server...\n");
    deployment.start();
    await this.deployments.save(deployment);
    this.tell(progress, "building");

    const image = await this.imageOf(application, deployment, progress);
    await this.scan(application, deployment, image, isLocal, print);

    deployment.launch();
    await this.deployments.save(deployment);
    this.tell(progress, "deploying");
    print("\n── Deploying ──────────────────────────────────\n");
    await this.replace(application, deployment, image, progress);
  }

  /** Built from its repository, unless it already is somebody else's image. */
  private async imageOf(
    application: Application,
    deployment: Deployment,
    { job, print, askedCommit }: Progress,
  ): Promise<string> {
    const { publishedImage } = application;
    if (publishedImage !== null) {
      print(`Pulling image: ${publishedImage}\n`);
      await this.runtime.pull(application.serverId, publishedImage);
      return publishedImage;
    }

    const branch = job.branch || application.branch;
    const checkout = await this.source.checkOut(application, {
      deploymentId: deployment.id,
      branch,
      print,
    });
    try {
      const { commit } = checkout;
      deployment.buildFrom(commit);
      await this.deployments.save(deployment);
      print(`Commit: ${shortHash(commit.hash)} - ${commit.message}\n`);
      if (commit.hash !== askedCommit) this.reports.building(deployment.id, commit.hash);

      const image = application.imageOf(commit.hash);
      await checkout.build(image, this.environmentOf(application));
      return image;
    } finally {
      await checkout.discard().catch(() => {});
    }
  }

  /** Only informs: whatever it finds, or if it fails, the deployment goes on. */
  private async scan(
    application: Application,
    deployment: Deployment,
    image: string,
    isLocal: boolean,
    print: Print,
  ): Promise<void> {
    if (!(application.wantsScan ?? this.scanner.isOnByDefault)) return;
    if (!isLocal) {
      print("\nVulnerability scan skipped (remote server).\n");
      deployment.recordScan("skipped");
      await this.deployments.save(deployment);
      return;
    }

    print("\n── Scanning image for vulnerabilities ──────\n");
    deployment.recordScan("scanning");
    await this.deployments.save(deployment);
    try {
      const { status, results } = await this.scanner.scan(image, print);
      if (status === "passed") {
        const { critical, high, medium, low } = results.summary;
        print(`Scan: ${critical} critical, ${high} high, ${medium} medium, ${low} low\n`);
      }
      deployment.recordScan(status, results);
    } catch (err) {
      print(`Vulnerability scan errored: ${(err as Error).message}\n`);
      deployment.recordScan("error");
    }
    await this.deployments.save(deployment);
  }

  private async replace(
    before: Application,
    deployment: Deployment,
    image: string,
    progress: Progress,
  ): Promise<void> {
    const { job, print } = progress;
    // Building takes minutes: what was edited meanwhile must count too.
    const application = await this.applications.findById(job.applicationId);
    if (!application) {
      throw new Error("Application was deleted while the deployment was running");
    }
    const domains = await this.domains.listByApplication(application.id);

    print("Stopping previous container(s)...\n");
    await this.runtime.remove(application).catch((err: Error) => {
      print(`Warning: could not remove previous container(s): ${err.message}\n`);
    });
    const spec = {
      application,
      image,
      deploymentId: deployment.id,
      domains,
      environment: this.environmentOf(application),
    };
    let containerId: string;
    try {
      containerId = await this.runtime.deploy({
        ...spec,
        commitHash: deployment.commitHash,
        // One of ours is in no registry: asking for it would be refused.
        mayPull: before.publishedImage !== null,
        print,
      });
      print("\n── Health check ───────────────────────────────\n");
      await this.health.check(application, domains, containerId, print);
    } catch (err) {
      print(`\n✗ ${(err as Error).message}\n`);
      progress.wentBack = await this.goBack(spec, print);
      throw err;
    }

    application.runIn(containerId, image);
    await this.applications.save(application);
    deployment.succeed(image);
    await this.deployments.save(deployment);
    this.tellSuccess(application, deployment, containerId, domains, progress);
  }

  /**
   * Runs what ran before again, as a rollback would: its image with today's
   * settings. Returns whether it could. If not, the new one is left as it is,
   * for its logs to be read.
   */
  private async goBack(spec: RunSpec, print: Print): Promise<boolean> {
    const { application } = spec;
    const image = application.runningImage;
    if (!image || image === spec.image) return false;
    try {
      if (await this.runtime.isImageGone(application.serverId, image)) {
        print(`The previous version (${image}) is gone: it cannot be restored.\n`);
        return false;
      }
      print(`Going back to the previous version (${image})...\n`);
      await this.runtime.remove(application);
      application.runIn(await this.runtime.run({ ...spec, image }), image);
      await this.applications.save(application);
      this.events.applicationChanged(application.id, "running");
      print("✓ The previous version is running again.\n");
      return true;
    } catch (err) {
      print(`Could not go back to the previous version: ${(err as Error).message}\n`);
      return false;
    }
  }

  private tellSuccess(
    application: Application,
    { commitHash }: Deployment,
    containerId: string,
    domains: Domain[],
    progress: Progress,
  ): void {
    const { job, print, askedCommit } = progress;
    this.tell(progress, "success", { containerId });
    const urls = domains.map(
      ({ https, domain }) => `  → ${https ? "https" : "http"}://${domain}\n`,
    );
    print(`\n${RULE}✓ Deployment successful!\n${urls.join("")}${RULE}`);

    const description = domains[0] ? `Deployed to ${domains[0].domain}` : "Deployed";
    this.reports.finished(job, "success", description, commitHash);
    if (askedCommit && askedCommit !== commitHash) {
      this.reports.closed(job.deploymentId, "success", "Superseded by a newer commit", askedCommit);
    }
    const branch = job.branch || application.branch;
    this.news.succeeded(application, { id: job.deploymentId, branch, commitHash });
  }

  private async recordFailure(progress: Progress, error: string): Promise<void> {
    const { job, print, deployment, askedCommit } = progress;
    print(`\n✗ Deployment failed: ${error}\n`);
    if (deployment) {
      deployment.fail(error);
      await this.deployments.save(deployment);
    }
    const application = await this.applications.findById(job.applicationId);
    if (application && !progress.wentBack) {
      application.changeStatus("error");
      // It may be deleted right now, which is not what went wrong.
      await this.applications.save(application).catch(() => {});
    }
    this.tell(progress, "failed", { error });

    const commitHash = deployment?.commitHash ?? null;
    this.reports.finished(job, "failure", `Deploy failed: ${error}`, commitHash);
    if (askedCommit && askedCommit !== commitHash) {
      this.reports.closed(job.deploymentId, "failure", "Deploy failed", askedCommit);
    }
    if (application) {
      const branch = job.branch || application.branch;
      this.news.failed(application, { id: job.deploymentId, branch, commitHash }, error);
    }
  }

  private tell({ job }: Progress, status: string, details: Record<string, unknown> = {}): void {
    const { deploymentId, applicationId } = job;
    this.events.deploymentChanged(deploymentId, status, { applicationId, ...details });
  }

  private environmentOf(application: Application): Record<string, string> {
    const { envVars } = application.toState();
    return envVars ? this.secrets.openEnvironment(envVars) : {};
  }
}
