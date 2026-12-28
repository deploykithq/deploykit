import { DomainError } from "@/shared/domain/errors";
import { canView } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ServiceAccess } from "@/modules/monitoring/domain/service-access";
import type { Page } from "@/modules/monitoring/application/page";
import type { LogFilter, LogReadModel } from "./log.read-model";

export class SearchLogsHandler<TEntry> {
  constructor(
    private readonly access: ServiceAccess,
    private readonly logs: LogReadModel<TEntry>,
  ) {}

  async execute(actor: Actor, filter: LogFilter, page: number): Promise<Page<TEntry>> {
    if (!canView(await this.access.roleOn(actor.user, filter.serviceId))) {
      throw new DomainError("NOT_FOUND", "Service not found");
    }
    const found = await this.logs.search(filter, page);
    return { ...found, totalPages: Math.max(1, found.totalPages) };
  }
}
