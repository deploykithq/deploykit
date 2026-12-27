import type { RemoteDockerService } from "../../../../services/remote-docker";
import type { ApplicationState } from "../../domain/application.entity";
import type { Commit } from "../../domain/deployment.entity";
import type { Print } from "../../domain/print";
import type { CloneOptions, Workspace } from "./workspace";

export class RemoteWorkspace implements Workspace {
  private readonly root: string;

  constructor(
    private readonly docker: RemoteDockerService,
    deploymentId: string,
    private readonly print: Print,
  ) {
    this.root = `/tmp/deploykit-builds/${deploymentId}`;
  }

  async clone(options: CloneOptions): Promise<Commit> {
    this.print("Cloning repository on remote server...\n");
    await this.docker.gitClone({ ...options, destPath: this.root, onLog: this.print });
    return this.docker.gitGetCommitInfo(this.root);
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
      await this.docker.writeEnvFile(context, environment);
    }
    const dockerfile = app.dockerfilePath || "Dockerfile";
    await this.docker.buildImage(context, image, dockerfile, this.print, app.buildArgs ?? {});
  }

  async discard(): Promise<void> {
    await this.docker.cleanup(this.root);
  }
}
