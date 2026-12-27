import type { Actor } from "../../../../shared/application/actor";

export interface ExistingApp {
  appId: number;
  privateKey: string;
  webhookSecret: string;
  clientId?: string;
  clientSecret?: string;
  apiBaseUrl?: string;
  webBaseUrl?: string;
}

export class ConnectAppCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: ExistingApp,
  ) {}
}
