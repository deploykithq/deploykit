import { DomainError } from "@/shared/domain/errors";
import { exportConfig } from "./config-export";
import { ManifestParseError, runImport } from "./config-import";

import type { ImportPlanI } from "@deploykit/shared";
import type { ConfigDocuments } from "@/modules/config/domain/config-documents";

export const yamlConfigDocuments: ConfigDocuments<ImportPlanI> = {
  export: (projectIds, includeSecrets) => exportConfig({ projectIds, includeSecrets }),

  async import({ manifest, secrets, dryRun, onMissingServer }) {
    try {
      return await runImport({
        manifestText: manifest,
        secretsText: secrets,
        dryRun,
        onMissingServer,
      });
    } catch (err) {
      if (err instanceof ManifestParseError) throw new DomainError("BAD_REQUEST", err.message);
      throw err;
    }
  },
};
