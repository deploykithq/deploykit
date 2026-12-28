import { NOTHING_SEEN, observe, replicasFor } from "@/modules/applications/domain/autoscaling";

import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { Load, ScalingMemory } from "@/modules/applications/domain/autoscaling";
import type { DomainRepository } from "@/modules/applications/domain/domain.repository";
import type { ScalingLog } from "@/modules/applications/domain/scaling-log";

const average = (values: number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** Adds and takes replicas by the load of each application that asks for it. */
export class AutoscaleHandler {
  /** Lost on a restart, after which each application is watched anew. */
  private readonly memories = new Map<string, ScalingMemory>();

  constructor(
    private readonly applications: ApplicationRepository,
    private readonly domains: DomainRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly log: ScalingLog,
  ) {}

  async execute(): Promise<void> {
    const applications = await this.applications.findAutoscaled();
    await Promise.all(
      applications.map((application) =>
        this.evaluate(application).catch((err: Error) =>
          console.error(`[autoscaler] ${application.name}:`, err.message),
        ),
      ),
    );
  }

  private async evaluate(application: Application): Promise<void> {
    const policy = application.scalingPolicy;
    if (policy.cpuTarget === null && policy.memoryTarget === null) return;
    // Traefik shares the load between replicas, and only routes to domains.
    if ((await this.domains.listByApplication(application.id)).length === 0) return;
    if (!(await this.runtime.isLocal(application.serverId))) return;

    const running = (await this.runtime.instances(application)).filter(
      ({ state }) => state === "running",
    );
    const load = await this.loadOf(application, running);
    if (!load) return;

    const now = Date.now();
    const memory = observe(policy, load, this.memories.get(application.id) ?? NOTHING_SEEN, now);
    this.memories.set(application.id, memory);
    const wanted = replicasFor(policy, memory, running.length, now);
    if (wanted === running.length) return;

    // If this fails it is remembered as not done, and tried again next time.
    await this.runtime.scale(application, wanted);
    application.scaleTo(wanted);
    await this.applications.save(application);
    await this.log.scaled(application, running.length, wanted, load);
    this.memories.set(application.id, { ...NOTHING_SEEN, lastScaledAt: now });
  }

  private async loadOf(application: Application, running: { id: string }[]): Promise<Load | null> {
    const stats = await Promise.all(
      running.map(({ id }) => this.runtime.stats(application.serverId, id)),
    );
    const known = stats.filter((one) => one !== null);
    if (known.length === 0) return null;
    return {
      cpu: average(known.map(({ cpu }) => application.shareOfCpu(cpu))),
      memory: average(known.map(({ memory }) => memory.percent)),
    };
  }
}
