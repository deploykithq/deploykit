import { DomainError } from "@/shared/domain/errors";
import { overallOf, statusOf, uptimeOf } from "@/modules/monitoring/domain/status-page";

import type { PublicStatus } from "@/modules/monitoring/domain/status-page";
import type { StatusPageReadModel } from "./status-page.read-model";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface StatusPage {
  title: string;
  overall: PublicStatus;
  services: {
    name: string;
    status: PublicStatus;
    uptime: { "24h": number | null; "7d": number | null; "90d": number | null };
  }[];
  updatedAt: number;
}

/** Anyone may read it, without an account. */
export class GetStatusPageHandler {
  constructor(private readonly views: StatusPageReadModel) {}

  async execute(slug: string): Promise<StatusPage> {
    const project = await this.views.findProject(slug);
    if (!project) throw new DomainError("NOT_FOUND", "Status page not found");

    const applications = await this.views.applicationsOf(project.id);
    const services = await Promise.all(
      applications.map(async ({ id, name, isRunning, hasOpenAlert }) => ({
        name,
        status: statusOf(isRunning, hasOpenAlert),
        uptime: {
          "24h": await this.uptime(id, DAY_MS),
          "7d": await this.uptime(id, 7 * DAY_MS),
          "90d": await this.uptime(id, 90 * DAY_MS),
        },
      })),
    );
    return {
      title: project.title,
      overall: overallOf(services.map((service) => service.status)),
      services,
      updatedAt: Date.now(),
    };
  }

  private async uptime(serviceId: string, windowMs: number): Promise<number | null> {
    const since = new Date(Date.now() - windowMs);
    return uptimeOf(await this.views.measuredHours(serviceId, since), windowMs);
  }
}
