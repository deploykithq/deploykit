import { DomainError } from "@/shared/domain/errors";

import type { GithubApp } from "@/modules/github/domain/github-app";
import type { GithubAppRepository } from "@/modules/github/domain/github-app.repository";

export const findApp = async (apps: GithubAppRepository, id: string): Promise<GithubApp> => {
  const app = await apps.findById(id);
  if (!app) throw new DomainError("NOT_FOUND", "GitHub App not found");
  return app;
};
