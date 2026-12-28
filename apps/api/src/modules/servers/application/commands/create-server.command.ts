import type { Actor } from "@/shared/application/actor";
import type { NewServer } from "@/modules/servers/domain/server.entity";

export class CreateServerCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: NewServer,
  ) {}
}
