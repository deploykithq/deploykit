import { decrypt, encrypt, generatePassword } from "../../../../lib/encryption";

import type { PasswordVault } from "../../domain/password-vault";

export const aesPasswordVault: PasswordVault = {
  generate: () => generatePassword(),
  seal: encrypt,
  open: decrypt,
};
