import { healthTargetOf } from "@/modules/applications/domain/health-check";

import type { Application } from "@/modules/applications/domain/application.entity";
import type { Domain } from "@/modules/applications/domain/domain";
import type {
  ContainerPort,
  HealthProbe,
  HealthTarget,
} from "@/modules/applications/domain/health-check";
import type { Print } from "@/modules/applications/domain/print";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** For the process to start, before asking it anything. */
const FIRST_WAIT_MAX_SEC = 5;

const describe = (target: Exclude<HealthTarget, { kind: "none" }>): string => {
  if (target.kind === "url") return `HTTP check → ${target.url}`;
  const path = target.kind === "http" ? target.path : "";
  return `${target.kind.toUpperCase()} check → the container, port ${target.port}${path}`;
};

export class HealthChecker {
  constructor(private readonly probe: HealthProbe) {}

  /** Throws if it does not answer and the application requires it. */
  async check(
    application: Application,
    domains: Domain[],
    containerId: string,
    print: Print,
  ): Promise<void> {
    const target = healthTargetOf(application, domains);
    if (target.kind === "none") {
      print(`${target.reason}\n`);
      return;
    }
    const app = application.toState();
    const startedAt = Date.now();
    const firstWait = Math.min(app.healthCheckInterval, FIRST_WAIT_MAX_SEC);
    print(`Waiting ${firstWait}s for container to initialize…\n`);
    await sleep(firstWait * 1000);
    print(`${describe(target)}\n`);
    const containerOf = (port: number): ContainerPort => ({
      serverId: app.serverId,
      containerId,
      port,
      isPublished: domains.length === 0,
    });

    const ask = () => this.ask(target, containerOf, app.healthCheckTimeout * 1000);
    let lastError = "";
    for (let attempt = 1; attempt <= app.healthCheckRetries; attempt++) {
      print(`  Attempt ${attempt}/${app.healthCheckRetries}…\n`);
      try {
        print(`  ✓ ${await ask()}\n`);
        const took = Date.now() - startedAt;
        print(`✓ Health check passed (${attempt} attempt(s), ${took}ms).\n`);
        return;
      } catch (err) {
        lastError = (err as Error).message || "Connection failed";
        print(`  → ${lastError}\n`);
      }
      if (attempt < app.healthCheckRetries) await sleep(app.healthCheckInterval * 1000);
    }

    if (app.healthCheckRequired) {
      throw new Error(
        `Health check failed after ${app.healthCheckRetries} attempt(s): ${lastError}`,
      );
    }
    print("⚠️ Health check failed — container is running but may not be ready.\n");
  }

  private async ask(
    target: Exclude<HealthTarget, { kind: "none" }>,
    containerOf: (port: number) => ContainerPort,
    timeoutMs: number,
  ): Promise<string> {
    if (target.kind === "tcp") {
      await this.probe.connect(containerOf(target.port), timeoutMs);
      return "TCP connection established.";
    }
    const status =
      target.kind === "url"
        ? await this.probe.request(target.url, timeoutMs)
        : await this.probe.requestContainer(containerOf(target.port), target.path, timeoutMs);
    // It answers, but an error is not being up.
    if (status < 200 || status >= 400) throw new Error(`HTTP ${status} (expected 2xx/3xx)`);
    return `HTTP ${status} — container is ready.`;
  }
}
