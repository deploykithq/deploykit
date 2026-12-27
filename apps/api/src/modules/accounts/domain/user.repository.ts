import type { User } from "./user.entity";

/** Port: where users are kept. */
export interface UserRepository {
  /** Whether nobody has registered yet. */
  isEmpty(): Promise<boolean>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** Newest first. */
  list(): Promise<User[]>;
  save(user: User): Promise<void>;
  /** Also deletes its memberships and API tokens. */
  delete(id: string): Promise<void>;
}
