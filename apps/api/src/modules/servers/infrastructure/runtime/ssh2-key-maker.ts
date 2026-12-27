import { generateKeyPair, parsePrivateKey, SshKeyParseError } from "../../../../lib/ssh-keygen";
import { DomainError } from "../../../../shared/domain/errors";

import type { KeyMaker } from "../../domain/key-maker";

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
