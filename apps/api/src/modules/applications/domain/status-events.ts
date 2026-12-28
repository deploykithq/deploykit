/** Port: tells whoever is watching. */
export interface StatusEvents {
  applicationChanged(applicationId: string, status: string): void;
  deploymentChanged(deploymentId: string, status: string, details: Record<string, unknown>): void;
}
