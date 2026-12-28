import { DomainError } from "@/shared/domain/errors";
import { canView } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { Application } from "@/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";

export const applicationNotFound = () => new DomainError("NOT_FOUND", "Application not found");

/** For what every member may see. Others cannot tell whether it exists. */
export const findVisible = async (
  access: ApplicationAccess,
  applications: ApplicationRepository,
  actor: Actor,
  applicationId: string,
): Promise<Application> => {
  const application = await applications.findById(applicationId);
  const role = application ? await access.roleIn(actor.user, application.projectId) : null;
  if (!application || !canView(role)) throw applicationNotFound();
  return application;
};

/** For after `roleOn`, which lets a global admin through without looking. */
export const findExisting = async (
  applications: ApplicationRepository,
  applicationId: string,
): Promise<Application> => {
  const application = await applications.findById(applicationId);
  if (!application) throw new Error(`Application ${applicationId} does not exist`);
  return application;
};
