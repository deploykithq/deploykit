import type { Deployable } from "./deployable";

/** Port: the applications that webhooks may deploy. Previews are not among them. */
export interface Deployables {
  onBranch(branch: string): Promise<Deployable[]>;
  /** Those that want pull request previews. */
  withPreviews(): Promise<Deployable[]>;
}
