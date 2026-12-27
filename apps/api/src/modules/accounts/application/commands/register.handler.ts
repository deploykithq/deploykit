import { DomainError } from "../../../../shared/domain/errors";
import { User } from "../../domain/user.entity";

import type { LoginAttempts } from "../../domain/login-attempts";
import type { PasswordHasher } from "../../domain/password-hasher";
import type { UserRepository } from "../../domain/user.repository";
import type { SessionStarter, StartedSession } from "../session-starter";
import type { RegisterCommand } from "./register.command";

/** Only for a new instance: its first user, who is its admin. */
export class RegisterHandler {
  constructor(
    private readonly attempts: LoginAttempts,
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly starter: SessionStarter,
  ) {}

  async execute({ ip, email, password }: RegisterCommand): Promise<StartedSession> {
    await this.attempts.count(ip);
    if (!(await this.users.isEmpty())) {
      throw new DomainError(
        "FORBIDDEN",
        "Registration disabled. Ask an admin to create your account.",
      );
    }
    const hash = await this.passwords.hash(password);
    const user = User.create({ email, password: hash, role: "admin" });
    await this.users.save(user);
    return this.starter.start(user, ip, "auth.register");
  }
}
