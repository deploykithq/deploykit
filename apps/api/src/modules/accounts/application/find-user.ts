import { DomainError } from "@/shared/domain/errors";

import type { User } from "@/modules/accounts/domain/user.entity";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";

export const findUser = async (users: UserRepository, id: string): Promise<User> => {
  const user = await users.findById(id);
  if (!user) throw new DomainError("NOT_FOUND", "User not found");
  return user;
};

/** `ownerId` is who may already have it. */
export const assertEmailIsFree = async (
  users: UserRepository,
  email: string,
  ownerId?: string,
): Promise<void> => {
  const user = await users.findByEmail(email);
  if (user && user.id !== ownerId) throw new DomainError("CONFLICT", "Email already in use");
};
