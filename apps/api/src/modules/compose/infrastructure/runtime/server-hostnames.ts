import { DomainUnavailableError, generateStackDomain } from "../../../../services/stack-domain";
import { DomainError } from "../../../../shared/domain/errors";

import type { Hostnames } from "../../domain/hostnames";

export const serverHostnames: Hostnames = {
  async generate(stackName, serverId) {
    try {
      return await generateStackDomain(stackName, serverId);
    } catch (err) {
      if (err instanceof DomainUnavailableError) throw new DomainError("BAD_REQUEST", err.message);
      throw err;
    }
  },
};
