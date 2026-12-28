import { generateKeyPair, parsePrivateKey, SshKeyParseError } from "./ssh-keygen";
import { DomainError } from "@/shared/domain/errors";

import type { KeyMaker } from "@/modules/servers/domain/key-maker";

export const ssh2KeyMaker: KeyMaker = {
  generate: (type, comment) => generateKeyPair(type, comment),
  publicHalfOf(privateKey) {
    try {
      return parsePrivateKey(privateKey);
    } catch (err) {
      if (err instanceof SshKeyParseError) throw new DomainError("BAD_REQUEST", err.message);
      throw err;
    }
  },
};
