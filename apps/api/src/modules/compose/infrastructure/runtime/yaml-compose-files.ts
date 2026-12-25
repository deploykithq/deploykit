import { ComposeFileError, listComposeServices } from "../../../../services/compose";
import { DomainError } from "../../../../shared/domain/errors";

import type { ComposeFiles } from "../../domain/compose-files";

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
