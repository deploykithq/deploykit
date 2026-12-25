import { decryptEnvVars, encrypt, encryptEnvVars } from "../../../../lib/encryption";

import type { SecretBox } from "../../domain/secret-box";

export const aesSecretBox: SecretBox = {
  seal: encrypt,
  sealEnvironment: encryptEnvVars,
  openEnvironment: decryptEnvVars,
};
