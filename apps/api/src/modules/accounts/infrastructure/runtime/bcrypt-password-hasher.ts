import bcrypt from "bcryptjs";

import type { PasswordHasher } from "../../domain/password-hasher";

const COST = 13;

export const bcryptPasswordHasher: PasswordHasher = {
  hash: (password) => bcrypt.hash(password, COST),
  matches: (password, hash) => bcrypt.compare(password, hash),
};
