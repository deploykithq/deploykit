export interface ManifestForm {
  /** Where the browser posts the manifest. */
  postUrl: string;
  manifest: string;
  webhookUrl: string;
  redirectUrl: string;
}

/** An App GitHub just made for us. Its secrets are not sealed yet. */
export interface RegisteredApp {
  appId: number;
  slug: string;
  name: string;
  ownerLogin?: string;
  htmlUrl?: string;
  pem: string;
  webhookSecret: string;
  clientId?: string;
  clientSecret?: string;
}

/** Port: GitHub's manifest flow, in which it makes the App we describe. */
export interface AppRegistration {
  /** Refuses with PRECONDITION_FAILED if GitHub could not reach this instance. */
  start(userId: string, options: { organization?: string; name?: string }): Promise<ManifestForm>;
  /** Whether that user started it, not long ago. True only once. */
  redeem(state: string, userId: string): Promise<boolean>;
  /** Exchanges the code GitHub gave the browser. */
  complete(code: string): Promise<RegisteredApp>;
}
