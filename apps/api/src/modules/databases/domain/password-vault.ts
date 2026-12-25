/** Port: where passwords come from, and how they are kept. */
export interface PasswordVault {
  generate(): string;
  seal(password: string): string;
  open(sealed: string): string;
}
