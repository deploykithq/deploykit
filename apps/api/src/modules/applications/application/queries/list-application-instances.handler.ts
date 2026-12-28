import { findVisible } from "@/modules/applications/application/find-application";

import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type {
  ApplicationRuntime,
  ContainerInstance,
} from "@/modules/applications/domain/application-runtime";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { ListApplicationInstancesQuery } from "./list-application-instances.query";

export class ListApplicationInstancesHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
  ) {}

  async execute({
    actor,
    applicationId,
  }: ListApplicationInstancesQuery): Promise<ContainerInstance[]> {
    const application = await findVisible(this.access, this.applications, actor, applicationId);
    return this.runtime.instances(application).catch(() => []);
  }
}
