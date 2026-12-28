import type { Commit, PullRequest, Push } from "@/modules/webhooks/domain/delivery";

/**
 * Reads what each site sends. The bodies are not validated as a whole: only
 * these fields are used, and each may be missing. Null is an incomplete one.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

const UNKNOWN = "unknown";

const branchOf = (body: any): string | undefined => body.ref?.replace("refs/heads/", "");

/**
 * Whether the push is that a branch was deleted: there is nothing to deploy.
 * GitHub says so; elsewhere, the branch is left at a commit of all zeros.
 */
export const deletesBranch = (body: any): boolean =>
  body.deleted === true || /^0{40,64}$/.test(body.after ?? "");

const pushOf = (branch: string | undefined, url: string | undefined, commit: Commit) =>
  branch && url ? { repository: { url }, branch, commit } : null;

/** A request to open, change or close one, or something else that happened to it. */
type PullRequestActionT = "open" | "close" | null;

export const github = {
  push: (body: any): Push | null =>
    pushOf(branchOf(body), body.repository?.clone_url || body.repository?.html_url, {
      hash: body.head_commit?.id || UNKNOWN,
      message: body.head_commit?.message || "",
    }),

  pullRequestAction: ({ action }: any): PullRequestActionT => {
    if (["opened", "synchronize", "reopened"].includes(action)) return "open";
    return action === "closed" ? "close" : null;
  },

  pullRequest(body: any): PullRequest | null {
    const { number, title, head } = body.pull_request ?? {};
    const label = `PR #${number}`;
    const push = pushOf(head?.ref, body.repository?.clone_url || body.repository?.html_url, {
      hash: head?.sha || UNKNOWN,
      message: `${label}: ${title || ""}`,
    });
    const closed = github.pullRequestAction(body) === "close";
    return push && number ? { ...push, number, label, closed } : null;
  },
};

export const gitlab = {
  push: (body: any): Push | null =>
    pushOf(branchOf(body), body.repository?.git_http_url || body.repository?.url, {
      hash: body.checkout_sha || UNKNOWN,
      message: body.commits?.[0]?.message || "",
    }),

  pullRequestAction: ({ object_attributes: attributes }: any): PullRequestActionT => {
    const action = attributes?.action;
    if (["open", "update", "reopen"].includes(action)) return "open";
    return ["merge", "close"].includes(action) ? "close" : null;
  },

  pullRequest(body: any): PullRequest | null {
    const { iid: number, title, source_branch: branch, last_commit } = body.object_attributes ?? {};
    const label = `MR !${number}`;
    const push = pushOf(branch, body.repository?.git_http_url || body.repository?.url, {
      hash: last_commit?.id || UNKNOWN,
      message: `${label}: ${title || ""}`,
    });
    const closed = gitlab.pullRequestAction(body) === "close";
    return push && number ? { ...push, number, label, closed } : null;
  },
};

/** GitHub's shape, or close to it: Gitea, Bitbucket, a script. */
export const anyPush = (body: any): Push | null =>
  pushOf(
    branchOf(body),
    body.repository?.clone_url || body.repository?.html_url || body.repository?.links?.html?.href,
    {
      hash: body.head_commit?.id || body.after || UNKNOWN,
      message: body.head_commit?.message || body.commits?.[0]?.message || "",
    },
  );
