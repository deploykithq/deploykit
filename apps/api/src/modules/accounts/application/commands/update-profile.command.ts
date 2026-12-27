import type { Actor } from "../../../../shared/application/actor";

/** Only the email: nobody may choose their own role. */
export class UpdateProfileCommand {
  constructor(
    public readonly actor: Actor,
    public readonly email: string,
  ) {}
}
