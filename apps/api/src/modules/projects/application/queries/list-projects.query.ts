import type { Actor } from "../../../../shared/application/actor";

export class ListProjectsQuery {
  constructor(public readonly actor: Actor) {}
}
