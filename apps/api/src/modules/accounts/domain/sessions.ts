export interface SessionTokens {
  /** Short-lived, and good until it expires. */
  accessToken: string;
  /** Buys the next pair, once. */
  refreshToken: string;
}

/** Port: who is logged in. */
export interface Sessions {
  open(userId: string): Promise<SessionTokens>;
  /** Whose session it is. Refuses with UNAUTHORIZED what is not one in use. */
  userOf(refreshToken: string): Promise<string>;
  close(refreshToken: string): Promise<void>;
  /** All that the user has open. An access token already given lasts its minutes. */
  closeAll(userId: string): Promise<void>;
}
