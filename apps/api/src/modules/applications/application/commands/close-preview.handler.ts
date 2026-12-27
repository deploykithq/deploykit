import type { ApplicationRepository } from "@/modules/applications/domain/application.repository";
import type { ApplicationRuntime } from "@/modules/applications/domain/application-runtime";
import type { CommitReports } from "@/modules/applications/domain/commit-reports";

/** For webhooks: removes the preview of a pull request, if it had one. */
export class ClosePreviewHandler {
  constructor(
    private readonly applications: ApplicationRepository,
    private readonly runtime: ApplicationRuntime,
    private readonly reports: CommitReports,
  ) {}

  async execute(parentId: string, number: number): Promise<void> {
    const previews = await this.applications.findPreviewsOf(parentId);
    const preview = previews.find((one) => one.previewNumber === number);
    if (!preview) return;

    await this.reports.previewRemoved(preview.id);
    if (preview.containerId) {
      await this.runtime.removeContainer(preview.serverId, preview.containerId).catch(() => {});
    }
    await this.applications.delete(preview.id);
  }
}
