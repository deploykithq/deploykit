import { writeFileSync } from "fs";
import path from "path";

import { BuildService } from "./build-service";
import { cloneRepository, commitIn, deleteCheckout } from "./local-git";

import type { BuildType } from "@deploykit/shared";
import type { ApplicationState } from "@/modules/applications/domain/application.entity";
import type { Commit } from "@/modules/applications/domain/deployment.entity";
import type { Print } from "@/modules/applications/domain/print";
import type { CloneOptions, Workspace } from "./workspace";

const builder = new BuildService();

export class LocalWorkspace implements Workspace {
  private root = "";

  constructor(
    private readonly deploymentId: string,
    private readonly print: Print,
  ) {}

  async clone(options: CloneOptions): Promise<Commit> {
    const { deploymentId, print } = this;
    this.root = await cloneRepository({ ...options, deploymentId, onLog: print });
    return commitIn(this.root);
  }

  async build(
    app: ApplicationState,
    directory: string,
    image: string,
    environment: Record<string, string>,
  ): Promise<void> {
    const contextPath = path.join(this.root, directory);
    const variables = Object.entries(environment);
    if (variables.length > 0) {
      const content = variables.map(([key, value]) => `${key}=${value}`).join("\n");
      writeFileSync(path.join(contextPath, ".env"), content);
    }
    await builder.build({
      contextPath,
      imageTag: image,
      buildType: app.buildType as BuildType,
      dockerfilePath: app.dockerfilePath || "./Dockerfile",
      buildArgs: app.buildArgs ?? {},
      port: app.port || undefined,
      startCommand: app.startCommand || undefined,
      onLog: this.print,
    });
  }

  async discard(): Promise<void> {
    deleteCheckout(this.deploymentId);
  }
}
