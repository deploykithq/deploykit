import type { Actor } from "@/shared/application/actor";
import type { ApplicationSettings } from "@/modules/applications/domain/application.entity";

/** Undefined leaves a value alone; null, or an empty secret, removes it. */
export interface UpdateApplicationInput extends ApplicationSettings {
  /** In the clear, like the webhook secret: the handler seals both. */
  sourceToken?: string | null;
  webhookSecret?: string | null;
  /** Both connect to a repository; null in either disconnects. */
  githubInstallationId?: string | null;
  githubRepoId?: number | null;
}

export class UpdateApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly input: UpdateApplicationInput,
  ) {}
}
