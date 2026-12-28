import type { ApplicationState } from "@/modules/applications/domain/application.entity";
import type { Commit } from "@/modules/applications/domain/deployment.entity";

export interface CloneOptions {
  url: string;
  branch: string;
  token?: string;
}

/** A directory of one deployment, on the server it is for. */
export interface Workspace {
  clone(options: CloneOptions): Promise<Commit>;
  /**
   * The environment is written to `.env`, where frontends look for it. Only
   * explicit build arguments go into the image, which anybody can inspect.
   */
  build(
    app: ApplicationState,
    directory: string,
    image: string,
    environment: Record<string, string>,
  ): Promise<void>;
  discard(): Promise<void>;
}
