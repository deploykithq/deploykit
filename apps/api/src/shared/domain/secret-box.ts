/** Port: how secrets are kept. The domain only ever holds them sealed. */
export interface SecretBox {
  seal(secret: string): string;
  sealEnvironment(variables: Record<string, string>): string;
  openEnvironment(sealed: string): Record<string, string>;
}
