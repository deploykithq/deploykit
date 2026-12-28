import { decrypt, encrypt, generatePassword } from "@/shared/infrastructure/security/encryption";

import type { PasswordVault } from "@/modules/databases/domain/password-vault";

export const aesPasswordVault: PasswordVault = {
  generate: () => generatePassword(),
  seal: encrypt,
  open: decrypt,
};
