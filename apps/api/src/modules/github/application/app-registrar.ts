import { createGithubApp, installUrlOf, toPublicApp } from "@/modules/github/domain/github-app";

import type { Actor } from "@/shared/application/actor";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { NewGithubApp, PublicGithubApp } from "@/modules/github/domain/github-app";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";
import type { GithubAudit } from "./github-audit";

export interface ConnectedApp {
  app: PublicGithubApp;
  installUrl: string;
}

type UnsealedApp = Omit<NewGithubApp, "clientSecret"> & { clientSecret?: string };

/** Stores a new App with its secrets sealed. */
export class AppRegistrar {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly secretBox: SecretBox,
    private readonly audit: GithubAudit,
  ) {}

  async register(
    actor: Actor,
    input: UnsealedApp,
    via: "manifest" | "manual",
  ): Promise<ConnectedApp> {
    const app = createGithubApp({
      ...input,
      clientSecret: input.clientSecret ? this.secretBox.seal(input.clientSecret) : null,
      privateKey: this.secretBox.seal(input.privateKey),
      webhookSecret: this.secretBox.seal(input.webhookSecret),
    });
    await this.apps.add(app);
    await this.audit.record(actor, {
      action: "github_app.create",
      resourceType: "github_app",
      resourceId: app.id,
      resourceName: app.name,
      metadata: { appId: app.appId, via },
    });
    return { app: toPublicApp(app), installUrl: installUrlOf(app) };
  }
}
