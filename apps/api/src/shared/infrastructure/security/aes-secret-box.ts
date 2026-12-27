import { decryptEnvVars, encrypt, encryptEnvVars } from "./encryption";

import type { SecretBox } from "../../domain/secret-box";

export const aesSecretBox: SecretBox = {
  seal: encrypt,
  sealEnvironment: encryptEnvVars,
  openEnvironment: decryptEnvVars,
};
