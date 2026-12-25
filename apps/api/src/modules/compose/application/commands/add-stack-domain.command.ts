import type { Actor } from "../../../../shared/application/actor";

export interface NewStackDomain {
  serviceName: string;
  domain: string;
  port: number;
  path?: string;
  https: boolean;
}

export class AddStackDomainCommand {
  constructor(
    public readonly actor: Actor,
    public readonly stackId: string,
    public readonly input: NewStackDomain,
  ) {}
}
