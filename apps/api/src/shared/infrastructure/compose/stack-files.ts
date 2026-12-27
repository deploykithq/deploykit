import { randomBytes } from "crypto";
import { platform, tmpdir } from "os";
import path from "path";

/**
 * Where the files of a stack are, and what goes in them.
 *
 * ── The same-path rule ──────────────────────────────────────────────────────
 * The API runs in a container with the host's Docker socket mounted, so the
 * daemon that executes everything is the host's. A relative bind in a Compose
 * file (./nginx.conf:/etc/nginx/nginx.conf) is resolved by the Compose client
 * into an absolute path and sent to that daemon — which then looks for it on
 * the host, not inside the API container.
 *
 * So the stack directory must exist at the *same absolute path* on both sides.
 * `COMPOSE_ROOT` (default /var/lib/deploykit/compose) is bind-mounted into the
 * API container at its own path in docker-compose.prod.yml. Break that and
 * mounted config files silently arrive as empty directories.
 *
 * Remote servers have no such split — the Compose client and the daemon are the
 * same machine — so the remote runner just creates the directory over SSH.
 */

const DEFAULT_COMPOSE_ROOT = "/var/lib/deploykit/compose";

/**
 * Where stack directories live. On Windows there is no host/container split to
 * reconcile (Docker Desktop, dev only), so fall back to a temp directory rather
 * than a POSIX path that cannot exist there.
 */
export const composeRoot = (): string =>
  process.env.COMPOSE_ROOT ||
  (platform() === "win32"
    ? path.join(tmpdir(), "deploykit-compose").replace(/\\/g, "/")
    : DEFAULT_COMPOSE_ROOT);

export const stackDir = (stackId: string): string => path.posix.join(composeRoot(), stackId);

/** Compose project name — prefixes every container, network and volume. */
export const composeProjectName = (stackName: string): string => `dk-${stackName}`;

/**
 * Serialize a `.env` for Compose.
 *
 * `$` is doubled because Compose interpolates env-file values: an unescaped `$`
 * in a generated password would be read as a variable reference and the
 * container would receive a truncated secret. Line breaks are rejected rather
 * than mangled — multi-line content belongs in a mount, not an env var.
 */
export const serializeEnvFile = (env: Record<string, string>): string =>
  Object.entries(env)
    .map(([key, value]) => {
      if (/[\r\n]/.test(value)) {
        throw new Error(
          `Environment variable "${key}" contains a line break. Use a file mount for multi-line values.`,
        );
      }
      return `${key}=${value.replace(/\$/g, "$$$$")}`;
    })
    .join("\n");

/** Reject a mount path that would escape the stack directory. */
export const assertContainedPath = (stackId: string, filePath: string): string => {
  const base = stackDir(stackId);
  const resolved = path.posix.normalize(path.posix.join(base, filePath));
  if (resolved !== base && !resolved.startsWith(`${base}/`)) {
    throw new Error(`Mount path escapes the stack directory: ${filePath}`);
  }
  return resolved;
};

/** Of the container of a one-off command, for it to be found if it has to go. */
export const oneOffName = (stackName: string): string =>
  `${composeProjectName(stackName)}-run-${randomBytes(6).toString("hex")}`;
