import type { Actor } from "@/shared/application/actor";
import type {
  ConfigDocuments,
  ImportOutcome,
  ImportRequest,
} from "@/modules/config/domain/config-documents";
import type { ConfigAudit } from "@/modules/config/application/config-audit";

/** Plans or applies: the same thing both times, so that what is confirmed is what is done. */
export class ImportConfigHandler<TPlan extends ImportOutcome> {
  constructor(
    private readonly documents: ConfigDocuments<TPlan>,
    private readonly audit: ConfigAudit,
  ) {}

  async execute(actor: Actor, request: ImportRequest): Promise<TPlan> {
    const plan = await this.documents.import(request);
    if (plan.applied) {
      await this.audit.record(actor, {
        action: "config.import",
        metadata: {
          created: plan.counts.create,
          skipped: plan.counts.skip + plan.counts["skip-exists"],
          secretsProvided: plan.secretsProvided,
          missingSecrets: plan.missingSecrets.length,
          warnings: plan.warnings.length,
        },
      });
    }
    return plan;
  }
}
