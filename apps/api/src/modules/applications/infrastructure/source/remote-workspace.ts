import { RemoteBuilder } from "./remote-builder";

import type { RemoteShell } from "@/shared/infrastructure/ssh/remote-shell";
import type { ApplicationState } from "@/modules/applications/domain/application.entity";
import type { Commit } from "@/modules/applications/domain/deployment.entity";
import type { Print } from "@/modules/applications/domain/print";
import type { CloneOptions, Workspace } from "./workspace";

export class RemoteWorkspace implements Workspace {
  private readonly root: string;
  private readonly builder: RemoteBuilder;

  constructor(
    shell: RemoteShell,
    deploymentId: string,
    private readonly print: Print,
  ) {
    this.builder = new RemoteBuilder(shell);
    // Not in a folder for all of them: it would belong to the first SSH user
    // who deploys, and any other could not write in it.
    this.root = `/tmp/deploykit-build-${deploymentId}`;
  }

  async clone(options: CloneOptions): Promise<Commit> {
    this.print("Cloning repository on remote server...\n");
    await this.builder.gitClone({ ...options, destPath: this.root, onLog: this.print });
    return this.builder.gitGetCommitInfo(this.root);
  }

  /** Always with a Dockerfile: Nixpacks and Buildpacks are not there. */
  async build(
    app: ApplicationState,
    directory: string,
    image: string,
    environment: Record<string, string>,
  ): Promise<void> {
    const context = directory ? `${this.root}/${directory}` : this.root;
    this.print("\n── Building image on remote server ──────────\n");
    if (Object.keys(environment).length > 0) {
      await this.builder.writeEnvFile(context, environment);
    }
    const dockerfile = app.dockerfilePath || "Dockerfile";
    await this.builder.buildImage(context, image, dockerfile, this.print, app.buildArgs ?? {});
  }

  async discard(): Promise<void> {
    await this.builder.cleanup(this.root);
  }
}
