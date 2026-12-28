import { ComposeFileError, listComposeServices } from "./compose-file";
import { DomainError } from "@/shared/domain/errors";

import type { ComposeFiles } from "@/modules/compose/domain/compose-files";

export const yamlComposeFiles: ComposeFiles = {
  servicesOf(composeFile) {
    try {
      return listComposeServices(composeFile);
    } catch (err) {
      const message =
        err instanceof ComposeFileError ? err.message : "Could not read that Compose file";
      throw new DomainError("BAD_REQUEST", message);
    }
  },
};
