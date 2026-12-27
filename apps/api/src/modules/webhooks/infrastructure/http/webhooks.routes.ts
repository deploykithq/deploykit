import { DomainError } from "@/shared/domain/errors";
import { rawBodyOf } from "./json-parser";
import { anyPush, deletesBranch, gitlab } from "./payloads";
import { instanceSecret } from "./webhook-secrets";

import type { FastifyInstance, FastifyRequest } from "fastify";
import type { DeployPushHandler } from "@/modules/webhooks/application/commands/deploy-push.handler";
import type { PreviewPullRequestHandler } from "@/modules/webhooks/application/commands/preview-pull-request.handler";
import type { DeliveryResult } from "@/modules/webhooks/domain/delivery";
import type { WebhookTokens } from "@/modules/webhooks/domain/webhook-tokens";
import type { GithubDeliveries } from "./github-deliveries";
import type { GithubSignatures } from "./webhook-secrets";

interface WebhookHandlersI {
  signatures: GithubSignatures;
  tokens: WebhookTokens;
  github: GithubDeliveries;
  deployPush: DeployPushHandler;
  previews: PreviewPullRequestHandler;
}

const header = (req: FastifyRequest, name: string): string | undefined => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const nothing = (message: string): DeliveryResult => ({ triggered: false, message });

const refused = (message: string) => new DomainError("UNAUTHORIZED", message);

/**
 * Deliveries come without a session: each is let in by its signature or token.
 * An event there is nothing to do about is still a 200, or its sender would
 * report the webhook as broken.
 */
export const createWebhookRoutes =
  ({ signatures, tokens, github, deployPush, previews }: WebhookHandlersI) =>
  (server: FastifyInstance): void => {
    const receive = (name: string, handle: (req: FastifyRequest) => Promise<DeliveryResult>) =>
      server.post(`/api/webhooks/${name}`, async (req, reply) => {
        try {
          const result = await handle(req);
          server.log.info(`[webhook/${name}] ${result.message}`);
          return reply.send(result);
        } catch (err) {
          const { message } = err as Error;
          if (err instanceof DomainError && err.code === "UNAUTHORIZED") {
            return reply.status(401).send({ error: message });
          }
          server.log.error(`[webhook/${name}] Error: ${message}`);
          return reply.status(500).send({ error: message });
        }
      });

    receive("github", async (req) => {
      const signer = await signatures.verify(
        rawBodyOf(req),
        header(req, "x-hub-signature-256"),
        header(req, "x-github-hook-installation-target-id"),
      );
      if (!signer) throw refused("Invalid webhook signature");
      return github.handle(header(req, "x-github-event"), req.body, signer.appId);
    });

    receive("gitlab", async (req) => {
      if (!instanceSecret()) {
        server.log.error("[webhook/gitlab] Rejected: set WEBHOOK_SECRET to receive webhooks");
      }
      if (!tokens.isInstances(header(req, "x-gitlab-token"))) {
        throw refused("Invalid webhook token");
      }
      const body = req.body as any;
      switch (body.object_kind) {
        case "push": {
          if (deletesBranch(body)) return nothing("Branch deleted — nothing to deploy");
          const push = gitlab.push(body);
          return push ? deployPush.execute(push) : nothing("Missing branch or repo URL");
        }
        case "merge_request": {
          if (!gitlab.pullRequestAction(body)) {
            return nothing(`Ignored MR action: ${body.object_attributes?.action}`);
          }
          const pullRequest = gitlab.pullRequest(body);
          return pullRequest ? previews.execute(pullRequest) : nothing("Missing MR metadata");
        }
        default:
          return nothing(`Ignored event: ${body.object_kind}`);
      }
    });

    receive("generic", async (req) => {
      if (deletesBranch(req.body)) return nothing("Branch deleted — nothing to deploy");
      const push = anyPush(req.body);
      return push
        ? deployPush.executeWithToken(push, header(req, "x-webhook-token"))
        : nothing("Could not extract branch/repo from payload");
    });
  };
