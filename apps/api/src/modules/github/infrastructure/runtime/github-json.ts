import type { InstallationFacts } from "@/modules/github/domain/installation";

/** An installation as GitHub's API and webhooks describe it. */
export interface InstallationJsonI {
  id: number | string;
  account?: { login?: string; type?: string; id?: number | string } | null;
  repository_selection?: string | null;
  suspended_at?: string | null;
}

export const installationFrom = (json: InstallationJsonI): InstallationFacts => ({
  installationId: Number(json.id),
  accountLogin: json.account?.login ?? "unknown",
  accountType: json.account?.type ?? null,
  accountId: json.account?.id ? Number(json.account.id) : null,
  repositorySelection: json.repository_selection ?? null,
  suspendedAt: json.suspended_at ? new Date(json.suspended_at) : null,
});
