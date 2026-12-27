import type { Actor } from "@/shared/application/actor";
import type { NewApplication } from "@/modules/applications/domain/application.entity";

export interface CreateApplicationInput extends NewApplication {
  /** In the clear: the handler seals it. */
  sourceToken?: string;
  /** Both or neither: half a connection is ignored. */
  githubInstallationId?: string;
  githubRepoId?: number;
}

export class CreateApplicationCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: CreateApplicationInput,
  ) {}
}
