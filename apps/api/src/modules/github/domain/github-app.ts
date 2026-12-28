/**
 * A GitHub App of this instance. A private App only installs on the account
 * that owns it, so there may be one per account.
 */
export interface GithubApp {
  id: string;
  /** GitHub's own number for it. */
  appId: number;
  slug: string;
  name: string;
  ownerLogin: string | null;
  htmlUrl: string | null;
  clientId: string | null;
  /** Sealed, like the two below: see `SecretBox`. */
  clientSecret: string | null;
  privateKey: string;
  webhookSecret: string;
  apiBaseUrl: string;
  webBaseUrl: string;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewGithubApp {
  appId: number;
  slug: string;
  name: string;
  ownerLogin?: string;
  htmlUrl?: string;
  clientId?: string;
  /** Sealed. */
  clientSecret: string | null;
  privateKey: string;
  webhookSecret: string;
  /** Of an enterprise server. */
  apiBaseUrl?: string;
  webBaseUrl?: string;
}

/** What clients see of one: never its keys, only whether it has a client secret. */
export type PublicGithubApp = Pick<
  GithubApp,
  | "id"
  | "appId"
  | "slug"
  | "name"
  | "ownerLogin"
  | "htmlUrl"
  | "apiBaseUrl"
  | "webBaseUrl"
  | "createdAt"
> & { hasClientSecret: boolean };

export const GITHUB_API = "https://api.github.com";
const GITHUB_WEB = "https://github.com";

export const createGithubApp = (input: NewGithubApp): GithubApp => {
  const now = new Date();
  return {
    id: crypto.randomUUID(),
    appId: input.appId,
    slug: input.slug,
    name: input.name,
    ownerLogin: input.ownerLogin ?? null,
    htmlUrl: input.htmlUrl ?? null,
    clientId: input.clientId ?? null,
    clientSecret: input.clientSecret,
    privateKey: input.privateKey,
    webhookSecret: input.webhookSecret,
    apiBaseUrl: input.apiBaseUrl ?? GITHUB_API,
    webBaseUrl: input.webBaseUrl ?? GITHUB_WEB,
    createdBy: null,
    createdAt: now,
    updatedAt: now,
  };
};

export const toPublicApp = (app: GithubApp): PublicGithubApp => ({
  id: app.id,
  appId: app.appId,
  slug: app.slug,
  name: app.name,
  ownerLogin: app.ownerLogin,
  htmlUrl: app.htmlUrl,
  apiBaseUrl: app.apiBaseUrl,
  webBaseUrl: app.webBaseUrl,
  createdAt: app.createdAt,
  hasClientSecret: !!app.clientSecret,
});

/** Where an admin installs it on an account. */
export const installUrlOf = ({ webBaseUrl, slug }: GithubApp): string =>
  `${webBaseUrl.replace(/\/+$/, "")}/apps/${slug}/installations/new`;
