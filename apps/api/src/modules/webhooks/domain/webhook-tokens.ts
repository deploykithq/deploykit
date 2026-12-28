/** Port: compares tokens, taking the same time whether or not they match. */
export interface WebhookTokens {
  isInstances(token: string | undefined): boolean;
  /** False too if the sealed one cannot be read. */
  matches(token: string | undefined, sealed: string): boolean;
}
