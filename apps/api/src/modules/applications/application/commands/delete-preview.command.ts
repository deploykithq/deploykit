import type { Actor } from "../../../../shared/application/actor";

export class DeletePreviewCommand {
  constructor(
    public readonly actor: Actor,
    public readonly previewId: string,
  ) {}
}
