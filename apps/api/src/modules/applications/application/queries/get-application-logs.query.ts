import type { Actor } from "../../../../shared/application/actor";

export class GetApplicationLogsQuery {
  constructor(
    public readonly actor: Actor,
    public readonly applicationId: string,
    public readonly tail: number,
  ) {}
}
