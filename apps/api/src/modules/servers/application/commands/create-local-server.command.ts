import type { Actor } from "../../../../shared/application/actor";

export class CreateLocalServerCommand {
  constructor(public readonly actor: Actor) {}
}
