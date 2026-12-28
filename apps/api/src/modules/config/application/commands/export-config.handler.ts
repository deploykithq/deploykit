import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type {
  ConfigDocuments,
  ExportedConfig,
  ImportOutcome,
} from "@/modules/config/domain/config-documents";
import type { ConfigAudit } from "@/modules/config/application/config-audit";

export class ExportConfigHandler {
  constructor(
    private readonly access: ProjectAccess,
    private readonly documents: ConfigDocuments<ImportOutcome>,
    private readonly audit: ConfigAudit,
  ) {}

  /** The router lets only admins in: no project's role covers all of them. */
  async instance(actor: Actor, includeSecrets: boolean): Promise<ExportedConfig> {
    const result = await this.documents.export(null, includeSecrets);
    await this.audit.record(actor, {
      action: "config.export",
      metadata: { scope: "instance", includeSecrets, ...result.counts },
    });
    return result;
  }

  /** Even without secrets it has Compose files, which take an operator to see. */
  async project(actor: Actor, projectId: string, includeSecrets: boolean): Promise<ExportedConfig> {
    const role = await this.access.roleIn(actor.user, projectId);
    if (!role) throw new DomainError("NOT_FOUND", "Project not found");
    assertCanOperate(role);

    const result = await this.documents.export([projectId], includeSecrets);
    await this.audit.record(actor, {
      action: "config.export",
      resourceType: "project",
      resourceId: projectId,
      metadata: { scope: "project", includeSecrets, ...result.counts },
    });
    return result;
  }
}
