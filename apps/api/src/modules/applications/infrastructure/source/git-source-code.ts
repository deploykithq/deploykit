import { getDockerForServer } from "../../../../services/docker-factory";
import { directoryInside } from "../../domain/source-code";
import { LocalWorkspace } from "./local-workspace";
import { RemoteWorkspace } from "./remote-workspace";
import { resolveSourceCredentials } from "./source-credentials";

import type { RemoteDockerService } from "../../../../services/remote-docker";
import type { Application } from "../../domain/application.entity";
import type { Print } from "../../domain/print";
import type { Checkout, SourceCode } from "../../domain/source-code";
import type { Workspace } from "./workspace";

/** Clones and builds on the server where the application runs. */
export class GitSourceCode implements SourceCode {
  async checkOut(
    application: Application,
    { deploymentId, branch, print }: { deploymentId: string; branch: string; print: Print },
  ): Promise<Checkout> {
    const app = application.toState();
    const directory = app.rootDirectory ? directoryInside(app.rootDirectory) : "";
    const { token, source } = await resolveSourceCredentials(app);
    if (source === "github_app") print("Using GitHub App installation credentials.\n");

    const { docker, isRemote } = await getDockerForServer(app.serverId);
    const workspace: Workspace = isRemote
      ? new RemoteWorkspace(docker as RemoteDockerService, deploymentId, print)
      : new LocalWorkspace(deploymentId, print);
    try {
      const commit = await workspace.clone({ url: app.repositoryUrl!, branch, token });
      return {
        commit,
        build: async (image, environment) => {
          if (directory) print(`Root directory: ${app.rootDirectory}\n`);
          await workspace.build(app, directory, image, environment);
        },
        discard: () => workspace.discard(),
      };
    } catch (err) {
      await workspace.discard().catch(() => {});
      throw err;
    }
  }
}
