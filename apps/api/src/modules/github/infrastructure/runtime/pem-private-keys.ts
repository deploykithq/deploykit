import { createPrivateKey } from "crypto";

import { DomainError } from "@/shared/domain/errors";

import type { PrivateKeys } from "@/modules/github/domain/private-keys";

export const pemPrivateKeys: PrivateKeys = {
  read(pasted) {
    const pem = pasted.replace(/\r\n/g, "\n").trim();
    try {
      createPrivateKey(pem);
    } catch {
      throw new DomainError(
        "BAD_REQUEST",
        "That does not look like a PEM private key. Paste the whole .pem file GitHub gave you, including its BEGIN and END lines.",
      );
    }
    return pem;
  },
};
