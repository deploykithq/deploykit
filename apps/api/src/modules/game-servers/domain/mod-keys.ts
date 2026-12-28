/** Whether a key is set, and how it ends for whoever set it to recognize it. */
export interface ModKeyStatus {
  configured: boolean;
  last4: string | null;
}

/** Port: the instance's keys for the mod sites that ask for one. */
export interface ModKeys<TKey extends string> {
  statusOf(key: TKey): Promise<ModKeyStatus>;
  /** Asks the site. Refuses with BAD_REQUEST a key it does not take. */
  check(key: TKey, value: string): Promise<void>;
  /** Null forgets it. */
  set(key: TKey, value: string | null, userId: string): Promise<void>;
}
