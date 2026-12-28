/** Port: the public address players connect to, if it is known. */
export interface HostAddress {
  find(): Promise<string | null>;
}
