import { DomainError } from "../../../shared/domain/errors";

/** A hostname routed to one service of a stack. */
export interface StackDomain {
  id: string;
  composeServiceId: string;
  /** Key under `services:` in the Compose file. */
  serviceName: string;
  domain: string;
  port: number;
  path: string | null;
  https: boolean;
  certificateResolver: string | null;
  createdAt: Date;
}

export const createStackDomain = (
  stackId: string,
  input: Pick<StackDomain, "serviceName" | "domain" | "port" | "https"> & { path?: string },
): StackDomain => ({
  id: crypto.randomUUID(),
  composeServiceId: stackId,
  serviceName: input.serviceName,
  domain: input.domain,
  port: input.port,
  path: input.path ?? null,
  https: input.https,
  certificateResolver: "letsencrypt",
  createdAt: new Date(),
});

/** Let's Encrypt does not issue for sslip.io, so those hosts stay on HTTP. */
export const canHaveCertificate = (host: string): boolean => !host.endsWith(".sslip.io");

/**
 * A typo would leave the routing labels attached to nothing, and a stack that
 * silently cannot be reached.
 */
export const assertServiceExists = (serviceName: string, services: string[]): void => {
  if (!services.includes(serviceName)) {
    throw new DomainError(
      "BAD_REQUEST",
      `This stack has no service named "${serviceName}". Available: ${services.join(", ")}`,
    );
  }
};
