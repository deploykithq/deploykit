import type { Application } from "./application.entity";
import type { Commit } from "./deployment.entity";
import type { Print } from "./print";

/** An application's repository, cloned where it is going to run. */
export interface Checkout {
  commit: Commit;
  /** Frontends take the environment as they are built; it is not left in the image. */
  build(image: string, environment: Record<string, string>): Promise<void>;
  discard(): Promise<void>;
}

/** Port: the code of applications. */
export interface SourceCode {
  /** Leaves nothing behind if it fails. */
  checkOut(
    application: Application,
    options: { deploymentId: string; branch: string; print: Print },
  ): Promise<Checkout>;
}

/** A directory of a repository, from its root. Throws if it is outside. */
export const directoryInside = (directory: string): string => {
  const refuse = () => new Error(`Invalid root directory: "${directory}"`);
  if (/^([\\/]|[a-zA-Z]:)/.test(directory)) throw refuse();
  const path: string[] = [];
  for (const part of directory.split(/[\\/]/)) {
    if (part === "..") {
      if (path.length === 0) throw refuse();
      path.pop();
    } else if (part && part !== ".") path.push(part);
  }
  return path.join("/");
};
