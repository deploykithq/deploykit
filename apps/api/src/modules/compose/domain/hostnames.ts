/** Port: makes up hostnames for stacks nobody gave one. */
export interface Hostnames {
  /** Refuses with BAD_REQUEST if this server gives nothing to derive one from. */
  generate(stackName: string, serverId?: string | null): Promise<string>;
}
