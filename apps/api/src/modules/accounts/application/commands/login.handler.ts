import { DomainError } from "@/shared/domain/errors";

import type { LoginAttempts } from "@/modules/accounts/domain/login-attempts";
import type { PasswordHasher } from "@/modules/accounts/domain/password-hasher";
import type { UserRepository } from "@/modules/accounts/domain/user.repository";
import type {
  SessionStarter,
  StartedSession,
} from "@/modules/accounts/application/session-starter";
import type { LoginCommand } from "./login.command";

export class LoginHandler {
  constructor(
    private readonly attempts: LoginAttempts,
    private readonly users: UserRepository,
    private readonly passwords: PasswordHasher,
    private readonly starter: SessionStarter,
  ) {}

  async execute({ ip, email, password }: LoginCommand): Promise<StartedSession> {
    await this.attempts.count(ip);
    const user = await this.users.findByEmail(email);
    if (!user || !(await this.passwords.matches(password, user.password))) {
      throw new DomainError("UNAUTHORIZED", "Invalid credentials");
    }
    return this.starter.start(user, ip, "auth.login");
  }
}
