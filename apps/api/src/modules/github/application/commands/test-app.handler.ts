import { findApp } from "../find-app";

import type { GithubApi } from "../../domain/github-api";
import type { GithubAppRepository } from "../../domain/github-app.repository";

export interface AppGrants {
  ok: true;
  name: string;
  permissions: Record<string, string>;
  events: string[];
}

/** Whether the stored key still works, and what it allows. */
export class TestAppHandler {
  constructor(
    private readonly apps: GithubAppRepository,
    private readonly api: GithubApi,
  ) {}

  async execute(id: string): Promise<AppGrants> {
    const { name, permissions, events } = await this.api.identityOf(await findApp(this.apps, id));
    return { ok: true, name, permissions, events };
  }
}
