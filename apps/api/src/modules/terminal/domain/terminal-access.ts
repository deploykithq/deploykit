/** Its message is for whoever asked. */
export class TerminalRefused extends Error {}

/** Port: who may open a shell, and where. */
export interface TerminalAccess {
  /**
   * The id of the container, if whoever holds this token may open a shell in
   * it. Refuses otherwise, without telling a container of somebody else's from
   * one that does not exist.
   */
  check(token: string, container: string): Promise<string>;
}
