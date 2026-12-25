import { findVisible } from "../find-application";

import type { ApplicationAccess } from "../../domain/application-access";
import type { ApplicationRuntime, ContainerInstance } from "../../domain/application-runtime";
import type { ApplicationRepository } from "../../domain/application.repository";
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
