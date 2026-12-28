/** Port: reads Compose files. */
export interface ComposeFiles {
  /** Refuses with BAD_REQUEST a file that could not be deployed. */
  servicesOf(composeFile: string): string[];
}
