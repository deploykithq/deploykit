import type { Actor } from "../../../../shared/application/actor";

export class RemoveProjectMemberCommand {
  constructor(
    public readonly actor: Actor,
    public readonly memberId: string,
  ) {}
}
