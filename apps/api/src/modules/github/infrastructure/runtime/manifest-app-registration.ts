import { DomainError } from "@/shared/domain/errors";
import { askingGithub } from "./github-errors";
import {
  assertWebhookReachable,
  buildManifest,
  consumeManifestState,
  convertManifestCode,
  issueManifestState,
  manifestPostUrl,
  manifestUrls,
} from "./github-manifest";

import type { AppRegistration } from "@/modules/github/domain/app-registration";
import type { ManifestUrlsI } from "./github-manifest";

const reachableUrls = (): ManifestUrlsI => {
  try {
    const urls = manifestUrls();
    assertWebhookReachable(urls);
    return urls;
  } catch (err) {
    throw new DomainError("PRECONDITION_FAILED", (err as Error).message);
  }
};

export const manifestAppRegistration: AppRegistration = {
  async start(userId, { organization, name }) {
    const urls = reachableUrls();
    const state = await issueManifestState(userId);
    return {
      postUrl: manifestPostUrl(state, organization),
      manifest: JSON.stringify(buildManifest(urls, name, organization)),
      webhookUrl: urls.webhookUrl,
      redirectUrl: urls.redirectUrl,
    };
  },
  redeem: (state, userId) => consumeManifestState(state, userId),
  complete: (code) =>
    askingGithub("Could not complete the GitHub App registration", () => convertManifestCode(code)),
};
