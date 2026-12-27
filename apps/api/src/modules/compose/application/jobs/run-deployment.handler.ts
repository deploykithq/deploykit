import type { SecretBox } from "@/shared/domain/secret-box";
import type { DeployLock } from "@/shared/domain/deploy-lock";
import type { DeploymentNews } from "@/modules/compose/domain/deployment-news";
import type {
  DeploymentReport,
  DeploymentReports,
} from "@/modules/compose/domain/deployment-reports";
import type { StackDomain } from "@/modules/compose/domain/stack-domain";
import type { StackDomainRepository } from "@/modules/compose/domain/stack-domain.repository";
import type { DeployMode } from "@/modules/compose/domain/stack-deployments";
import type { StackRuntime } from "@/modules/compose/domain/stack-runtime";
import type { Stack } from "@/modules/compose/domain/stack.entity";
import type { StackRepository } from "@/modules/compose/domain/stack.repository";

const RULE = "══════════════════════════════════════════════\n";

const urlOf = ({ https, domain, path }: StackDomain): string =>
  `${https ? "https" : "http"}://${domain}${path ?? ""}`;

/** For the worker: carries out a deployment that was asked for. */
export class RunDeploymentHandler {
  constructor(
    private readonly stacks: StackRepository,
    private readonly domains: StackDomainRepository,
    private readonly secretBox: SecretBox,
    private readonly runtime: StackRuntime,
    private readonly lock: DeployLock,
    private readonly reports: DeploymentReports,
    private readonly news: DeploymentNews,
  ) {}

  async execute(stackId: string, deploymentId: string, mode: DeployMode): Promise<void> {
    const report = this.reports.of(deploymentId, stackId);
    let stack: Stack | null = null;
    try {
      await this.lock.acquire(stackId, deploymentId, () =>
        report.log(
          "Another deployment of this stack is in progress — waiting for it to finish...\n",
        ),
      );
      report.log("Loading stack configuration...\n");
      stack = await this.stacks.findById(stackId);
      if (!stack) throw new Error("Compose service not found");

      await this.deploy(stack, mode, report);
      this.news.succeeded(stack, deploymentId);
    } catch (err) {
      const message = (err instanceof Error && err.message) || String(err) || "Unknown error";
      report.log(`\n✗ Deployment failed: ${message}\n`);
      await report.failed(message);
      if (stack) {
        stack.changeStatus("error");
        // It may have been deleted meanwhile, which is not what went wrong.
        await this.stacks.save(stack).catch(() => {});
        this.news.failed(stack, deploymentId, message);
      }
      throw err;
    } finally {
      await this.lock.release(stackId, deploymentId);
    }
  }

  private async deploy(stack: Stack, mode: DeployMode, report: DeploymentReport): Promise<void> {
    await report.started();
    const domains = await this.domains.listOf(stack.id);
    const { envVars } = stack.toState();
    const environment = envVars ? this.secretBox.openEnvironment(envVars) : {};
    await this.runtime.deploy(stack, { domains, environment, mode }, (text) => report.log(text));

    stack.changeStatus("running");
    await this.stacks.save(stack);
    await report.succeeded();
    const urls = domains.map((domain) => `  → ${urlOf(domain)}\n`);
    report.log(`\n${RULE}✓ Stack deployed!\n${urls.join("")}${RULE}`);
  }
}
