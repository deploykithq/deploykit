import { findVisible } from "../find-application";

import type { ContainerStats } from "../../../../shared/domain/container-stats";
import type { ApplicationAccess } from "../../domain/application-access";
import type { ApplicationRuntime } from "../../domain/application-runtime";
import type { ApplicationRepository } from "../../domain/application.repository";
import type { GetApplicationStatsQuery } from "./get-application-stats.query";

export class GetApplicationStatsHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
  ) {}

  async execute({
    actor,
    applicationId,
  }: GetApplicationStatsQuery): Promise<ContainerStats | null> {
    const application = await findVisible(this.access, this.applications, actor, applicationId);
    const { serverId, containerId } = application;
    if (!containerId) return null;
    return this.runtime.stats(serverId, containerId).catch(() => null);
  }
}
