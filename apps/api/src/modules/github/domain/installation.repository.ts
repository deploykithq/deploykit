import type { Installation, InstallationFacts } from "./installation";

/** Port: where installations are kept. */
export interface InstallationRepository {
  /** Of every App, by account name. */
  list(): Promise<Installation[]>;
  findById(id: string): Promise<Installation | null>;
  /** Adds it to the App, or brings it up to date. */
  put(githubAppId: string, facts: InstallationFacts): Promise<Installation>;
  /** Applications stay, disconnected. */
  delete(id: string): Promise<void>;
  deleteByNumber(installationId: number): Promise<void>;
}
