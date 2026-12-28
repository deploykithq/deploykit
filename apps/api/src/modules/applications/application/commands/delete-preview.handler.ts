import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { AuditLog } from "@/shared/application/audit.port";
import type { ApplicationAccess } from "@/modules/applications/domain/application-access";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { DeletePreviewCommand } from "./delete-preview.command";

export class DeletePreviewHandler {
  constructor(
    private readonly access: ApplicationAccess,
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly audit: AuditLog<"application.delete", "application">,
  ) {}

  async execute({ actor, previewId }: DeletePreviewCommand): Promise<void> {
    const preview = await this.applications.findById(previewId);
    const { isPreview, previewPrNumber } = preview?.toState() ?? {};
    if (!preview || !isPreview) throw new DomainError("NOT_FOUND", "Preview not found");
    assertCanOperate(await this.access.roleIn(actor.user, preview.projectId));

    if (preview.containerId) {
      await this.runtime.removeContainer(preview.serverId, preview.containerId).catch(() => {});
    }
    await this.applications.delete(previewId);

    await this.audit.record(actor, {
      action: "application.delete",
      resourceType: "application",
      resourceId: preview.id,
      resourceName: preview.name,
      metadata: { preview: true, prNumber: previewPrNumber },
    });
  }
}
