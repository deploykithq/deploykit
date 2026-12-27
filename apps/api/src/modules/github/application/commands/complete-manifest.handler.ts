import { DomainError } from "@/shared/domain/errors";

import type { AppRegistration } from "@/modules/github/domain/app-registration";
import type { AppRegistrar, ConnectedApp } from "@/modules/github/application/app-registrar";
import type { CompleteManifestCommand } from "./complete-manifest.command";

export class CompleteManifestHandler {
  constructor(
    private readonly registration: AppRegistration,
    private readonly registrar: AppRegistrar,
  ) {}

  async execute({ actor, code, state }: CompleteManifestCommand): Promise<ConnectedApp> {
    if (!(await this.registration.redeem(state, actor.user.id))) {
      throw new DomainError(
        "BAD_REQUEST",
        "This registration link has expired or was already used. Start again from Settings.",
      );
    }
    const { pem, ...app } = await this.registration.complete(code);
    return this.registrar.register(actor, { ...app, privateKey: pem }, "manifest");
  }
}
