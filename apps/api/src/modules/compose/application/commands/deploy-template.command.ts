import type { Actor } from "../../../../shared/application/actor";

export interface DeployTemplateInput {
  templateId: string;
  projectId: string;
  name: string;
  serverId?: string | null;
  /** Made up when it is missing. */
  domain?: string;
}

export class DeployTemplateCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: DeployTemplateInput,
  ) {}
}
