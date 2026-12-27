import { DomainError } from "@/shared/domain/errors";
import { GITHUB_API } from "@/modules/github/domain/github-app";

import type { SecretBox } from "@/shared/domain/secret-box";
import type { GithubApi } from "@/modules/github/domain/github-api";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";
import type { PrivateKeys } from "@/modules/github/domain/private-keys";
import type { AppRegistrar, ConnectedApp } from "@/modules/github/application/app-registrar";
import type { ConnectAppCommand } from "./connect-app.command";

/**
 * For an App made by hand. GitHub is asked who it is with the given key, which
 * proves the key and spares typing the rest.
 */
export class ConnectAppHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly keys: PrivateKeys,
    private readonly api: GithubApi,
    private readonly secretBox: SecretBox,
    private readonly registrar: AppRegistrar,
  ) {}

  async execute({ actor, input }: ConnectAppCommand): Promise<ConnectedApp> {
    if (await this.apps.findByAppId(input.appId)) {
      throw new DomainError("CONFLICT", "That GitHub App is already connected.");
    }
    const privateKey = this.keys.read(input.privateKey);
    const { slug, name, ownerLogin, htmlUrl } = await this.api.identityOf({
      appId: input.appId,
      privateKey: this.secretBox.seal(privateKey),
      apiBaseUrl: input.apiBaseUrl ?? GITHUB_API,
    });
    return this.registrar.register(
      actor,
      { ...input, privateKey, slug, name, ownerLogin, htmlUrl },
      "manual",
    );
  }
}
