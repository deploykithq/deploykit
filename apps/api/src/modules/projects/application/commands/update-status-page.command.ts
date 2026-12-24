import type { Actor } from "../../../../shared/application/actor";

export class UpdateStatusPageCommand {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
    public readonly page: { enabled: boolean; slug?: string; title?: string },
  ) {}
}
