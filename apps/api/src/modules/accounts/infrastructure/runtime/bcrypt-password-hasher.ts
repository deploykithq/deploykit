import bcrypt from "bcryptjs";

import type { PasswordHasher } from "@/modules/accounts/domain/password-hasher";

const COST = 13;

export const bcryptPasswordHasher: PasswordHasher = {
  hash: (password) => bcrypt.hash(password, COST),
  matches: (password, hash) => bcrypt.compare(password, hash),
};
