import type { Actor } from "../../../../shared/application/actor";

export class GetMyProjectRoleQuery {
  constructor(
    public readonly actor: Actor,
    public readonly projectId: string,
  ) {}
}
