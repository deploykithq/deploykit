/**
 * Composition root: the only file that knows every layer. Each port gets its
 * adapter here, and each handler the ports it asks for.
 */
import { db } from "@/db/index";
import { createAuditLog } from "@/shared/infrastructure/audit/audit.adapter";
import { projectAccess } from "@/modules/projects/projects.api";
import { ExportConfigHandler } from "@/modules/config/application/commands/export-config.handler";
import { ImportConfigHandler } from "@/modules/config/application/commands/import-config.handler";
import { yamlConfigDocuments as documents } from "@/modules/config/infrastructure/documents/yaml-config-documents";
import { createConfigRouter } from "@/modules/config/infrastructure/trpc/config.router";

const audit = createAuditLog(db);

export const configRouter = createConfigRouter({
  export: new ExportConfigHandler(projectAccess, documents, audit),
  import: new ImportConfigHandler(documents, audit),
});
