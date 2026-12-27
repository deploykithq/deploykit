import { randomBytes } from "crypto";

import { DomainError } from "../../../../shared/domain/errors";
import { resolveHostAddress } from "../../../../shared/infrastructure/host-address";

import type { Hostnames } from "../../domain/hostnames";

/** So that two deployments of one template do not collide. */
const suffix = (): string => randomBytes(2).toString("hex");

/**
 * The hostname a template's `${domain}` resolves to. A one-click template is
 * not one-click if it first demands a DNS record. In order of preference:
 *
 *   1. `TEMPLATES_BASE_DOMAIN` — a wildcard domain the operator points at this
 *      host. The only option that can carry a real Let's Encrypt certificate.
 *   2. sslip.io against the target server's IP. Resolves without any DNS setup
 *      (sslip.io answers `<anything>.1.2.3.4.sslip.io` with 1.2.3.4).
 *   3. None: asking for a domain beats deploying a stack nobody can reach.
 */
export const serverHostnames: Hostnames = {
  async generate(stackName, serverId) {
    const base = process.env.TEMPLATES_BASE_DOMAIN?.trim().replace(/^\.+/, "");
    if (base) return `${stackName}-${suffix()}.${base}`.toLowerCase();

    const address = await resolveHostAddress(serverId);
    if (address) return `${stackName}-${suffix()}.${address}.sslip.io`.toLowerCase();

    throw new DomainError(
      "BAD_REQUEST",
      "This template needs a domain, and DeployKit cannot derive one for this server. " +
        "Enter a domain, or set TEMPLATES_BASE_DOMAIN (a wildcard domain pointing here) " +
        "or PUBLIC_IP so one can be generated.",
    );
  },
};
