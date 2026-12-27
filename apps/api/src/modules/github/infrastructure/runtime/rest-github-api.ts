import {
  appAuth,
  listInstallationRepositories,
  listRepositoryBranches,
} from "../../../../services/github-app";
import { ghRequest, GitHubApiError } from "../../../../services/github-client";
import { askingGithub } from "./github-errors";
import { installationFrom } from "./github-json";

import type { AppCredentials, AppIdentity, GithubApi } from "../../domain/github-api";
import type { InstallationJsonI } from "./github-json";

interface AppJsonI {
  slug: string;
  name: string;
  owner?: { login?: string };
  html_url?: string;
  permissions: Record<string, string>;
  events: string[];
}

const asApp = async <T>(app: AppCredentials, path: string): Promise<T> =>
  (await ghRequest<T>(path, { auth: appAuth(app), baseUrl: app.apiBaseUrl })).data;

export const restGithubApi: GithubApi = {
  identityOf: (app) =>
    askingGithub("GitHub rejected those credentials", async (): Promise<AppIdentity> => {
      const json = await asApp<AppJsonI>(app, "/app");
      return {
        slug: json.slug,
        name: json.name,
        ownerLogin: json.owner?.login,
        htmlUrl: json.html_url,
        permissions: json.permissions,
        events: json.events,
      };
    }),

  installationOf: (app, installationId) =>
    askingGithub("Could not read that installation", async () => {
      try {
        return installationFrom(
          await asApp<InstallationJsonI>(app, `/app/installations/${installationId}`),
        );
      } catch (err) {
        if (err instanceof GitHubApiError && err.status === 404) return null;
        throw err;
      }
    }),

  installationsOf: (app) =>
    askingGithub("Could not list installations", async () =>
      (await asApp<InstallationJsonI[]>(app, "/app/installations?per_page=100")).map(
        installationFrom,
      ),
    ),

  repositoriesOf: (installation) =>
    askingGithub("Could not list repositories", () => listInstallationRepositories(installation)),

  branchesOf: (installation, repoFullName) =>
    askingGithub("Could not list branches", () =>
      listRepositoryBranches(installation, repoFullName),
    ),
};
