import type { Actor } from "@/shared/application/actor";
import type { Domain } from "@/modules/applications/domain/domain";

export class AddDomainCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: Pick<Domain, "applicationId" | "domain" | "port" | "https">,
  ) {}
}
