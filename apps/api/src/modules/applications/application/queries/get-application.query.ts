import type { Actor } from "../../../../shared/application/actor";

export class GetApplicationQuery {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
  ) {}
}
