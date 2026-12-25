import type { Actor } from "../../../../shared/application/actor";

export class ListPreviewsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly parentId: string,
  ) {}
}
