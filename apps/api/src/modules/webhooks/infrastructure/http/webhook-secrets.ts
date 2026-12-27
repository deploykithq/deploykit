import { createHmac, timingSafeEqual } from "crypto";
import { eq } from "drizzle-orm";

import { githubApps } from "../../../../db/schema/index";
import { decrypt } from "../../../../shared/infrastructure/security/encryption";

import type { DB } from "../../../../db/index";
import type { WebhookTokens } from "../../domain/webhook-tokens";

/** The instance's own, for webhooks set up by hand. */
export const instanceSecret = (): string => process.env.WEBHOOK_SECRET || "";

const equal = (given: string, expected: string): boolean => {
  const [a, b] = [Buffer.from(given), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
};

const tryDecrypt = (sealed: string): string | null => {
  try {
    return decrypt(sealed);
  } catch {
    return null;
  }
};

export const webhookTokens: WebhookTokens = {
  isInstances(token) {
    const secret = instanceSecret();
    return !!token && !!secret && equal(token, secret);
  },
  matches(token, sealed) {
    const secret = tryDecrypt(sealed);
    return !!token && !!secret && equal(token, secret);
  },
};

interface SecretI {
  secret: string;
  /** Our id of the App it belongs to; null for the instance's. */
  appId: string | null;
}

/** Knows which of our secrets signed a GitHub delivery. */
export class GithubSignatures {
  constructor(private readonly db: DB) {}

  /**
   * Null if none did. Otherwise, the App whose secret it was: only that App
   * may speak of its installations, whatever the headers say.
   */
  async verify(
    body: Buffer | undefined,
    signature: string | undefined,
    targetId: string | undefined,
  ): Promise<{ appId: string | null } | null> {
    const secrets = await this.secretsFor(targetId);
    if (secrets.length === 0) {
      console.error(
        "[webhook] No webhook secret configured — rejecting webhook. " +
          "Register a GitHub App, or set WEBHOOK_SECRET in your environment.",
      );
    }
    if (!body || !signature) return null;
    // All are compared, so that the time taken does not tell which one matched.
    const matching = secrets.filter(({ secret }) =>
      equal(signature, `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`),
    );
    if (matching.length === 0) return null;
    return { appId: matching.find(({ appId }) => appId)?.appId ?? null };
  }

  /**
   * A delivery names its App in a header. That only narrows the search: the
   * secret still has to match.
   */
  private async secretsFor(targetId: string | undefined): Promise<SecretI[]> {
    const number = Number(targetId);
    const { githubApps: query } = this.db.query;
    const named = Number.isFinite(number)
      ? await query.findMany({ where: eq(githubApps.appId, number) })
      : [];
    const apps = named.length > 0 ? named : await query.findMany();

    const secrets: SecretI[] = apps.flatMap((app) => {
      const secret = tryDecrypt(app.webhookSecret);
      if (secret) return [{ secret, appId: app.id }];
      console.error(
        `[webhook] Could not decrypt the webhook secret of GitHub App ${app.appId} — ` +
          "has ENCRYPTION_KEY changed?",
      );
      return [];
    });
    if (instanceSecret()) secrets.push({ secret: instanceSecret(), appId: null });
    return secrets;
  }
}
