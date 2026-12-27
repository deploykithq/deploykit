import { canView } from "@/shared/domain/project-role";
import { applicationNotFound } from "@/modules/applications/application/find-application";

import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationDetail, ApplicationReadModel } from "./application.read-model";
import type { ListPreviewsQuery } from "./list-previews.query";

export class ListPreviewsHandler<TPreview> {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly views: ApplicationReadModel<ApplicationDetail, unknown, TPreview>,
  ) {}

  async execute({ actor, parentId }: ListPreviewsQuery): Promise<TPreview[]> {
    const role = await this.access.roleOn(actor.user, parentId);
    if (!canView(role)) throw applicationNotFound();
    return this.views.listPreviews(parentId);
  }
}
