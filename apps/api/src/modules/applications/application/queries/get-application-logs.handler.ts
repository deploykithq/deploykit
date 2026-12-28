import { findVisible } from "@/modules/applications/application/find-application";

import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { GetApplicationLogsQuery } from "./get-application-logs.query";

export class GetApplicationLogsHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
  ) {}

  async execute({ actor, applicationId, tail }: GetApplicationLogsQuery): Promise<string> {
    const application = await findVisible(this.access, this.applications, actor, applicationId);
    const { serverId, containerId } = application;
    if (!containerId) return "";
    return this.runtime.logs(serverId, containerId, tail).catch(() => "");
  }
}
