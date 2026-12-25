import { findVisible } from "../find-application";

import type { ApplicationAccess } from "../../domain/application-access";
import type { ApplicationRuntime } from "../../domain/application-runtime";
import type { ApplicationRepository } from "../../domain/application.repository";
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
