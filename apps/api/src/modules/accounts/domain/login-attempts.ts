/** Port: counts the attempts to log in or register, by address. */
export interface LoginAttempts {
  /** Counts one more. Refuses with TOO_MANY_REQUESTS if there were too many lately. */
  count(ip: string): Promise<void>;
}
