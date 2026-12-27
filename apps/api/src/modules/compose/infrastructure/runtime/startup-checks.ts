import { access, mkdir } from "fs/promises";

import { localComposeRunner } from "@/shared/infrastructure/compose/local-compose-runner";
import { composeRoot } from "@/shared/infrastructure/compose/stack-files";
import {
  listTemplates,
  registryUrl,
} from "@/modules/compose/infrastructure/catalogue/template-catalog";

/**
 * Warn (don't fail) when Compose stacks cannot work on this host.
 *
 * Deliberately advisory: applications and databases are unaffected by a missing
 * Compose plugin, so refusing to boot over it would take down a working
 * instance for a feature the operator may not use. Checked at startup rather
 * than at deploy time so the problem surfaces before someone tries.
 */
export const checkComposeSupport = async (): Promise<void> => {
  if (!(await localComposeRunner.available())) {
    console.warn(
      "[compose] `docker compose` is not available on this host — Compose stacks " +
        "cannot be deployed locally. Install the Compose plugin " +
        "(Alpine: docker-cli-compose, Debian: docker-compose-plugin).",
    );
    return;
  }

  const root = composeRoot();
  try {
    await mkdir(root, { recursive: true });
    await access(root);
  } catch (err: any) {
    console.warn(
      `[compose] COMPOSE_ROOT (${root}) is not writable: ${err?.message ?? err}. ` +
        "Stacks with mounted config files will fail to deploy.",
    );
    return;
  }

  console.log(`[compose] Ready (stack directory: ${root})`);
};

/**
 * Warn (don't fail) when the template catalogue cannot be reached.
 *
 * Blueprints are fetched from a public registry rather than bundled into the
 * image, so a blocked egress or a mistyped `TEMPLATES_REGISTRY_URL` leaves the
 * Templates page empty with no clue in the server log. Doing it at startup also
 * warms the cache, which is what keeps the page working through a later outage.
 *
 * Advisory for the same reason as the Compose check: nothing else in DeployKit
 * depends on the catalogue.
 */
export const checkTemplateRegistry = async (): Promise<void> => {
  const { templates, source, error } = await listTemplates();

  if (source === "unavailable") {
    console.warn(
      `[templates] Cannot reach the registry at ${registryUrl()} (${error}). ` +
        "The Templates page will be empty until it is reachable.",
    );
    return;
  }

  if (source === "stale") {
    console.warn(
      `[templates] Registry at ${registryUrl()} is unreachable (${error}); ` +
        `serving ${templates.length} cached template(s).`,
    );
    return;
  }

  console.log(`[templates] ${templates.length} template(s) from ${registryUrl()}`);
};
