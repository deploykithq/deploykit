/** Who is asking, and from where. A tRPC context is structurally one already. */
export interface Actor {
  user: { id: string; email: string; role: string };
  ip: string;
  /** Set when the actor came in with an API token instead of a session. */
  apiToken: { id: string; name: string } | null;
}
