export type Role = "admin" | "operator" | "viewer";

export interface UserState {
  id: string;
  email: string;
  /** Hashed: see `PasswordHasher`. */
  password: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A user as anyone sees it, itself included. */
export type PublicUser = Omit<UserState, "password">;

export class User {
  constructor(private state: UserState) {}

  static create(input: { email: string; password: string; role: Role }): User {
    const now = new Date();
    return new User({ ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now });
  }

  get id(): string {
    return this.state.id;
  }

  get email(): string {
    return this.state.email;
  }

  get password(): string {
    return this.state.password;
  }

  get role(): string {
    return this.state.role;
  }

  changeEmail(email: string): void {
    this.change({ email });
  }

  /** Takes it hashed. */
  changePassword(password: string): void {
    this.change({ password });
  }

  changeRole(role: Role): void {
    this.change({ role });
  }

  toState(): UserState {
    return { ...this.state };
  }

  toPublic(): PublicUser {
    const { password: _, ...rest } = this.state;
    return rest;
  }

  private change(changes: Partial<UserState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
