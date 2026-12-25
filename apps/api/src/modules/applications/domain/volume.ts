import { DomainError } from "../../../shared/domain/errors";

/** Host paths that must never be mounted. */
const FORBIDDEN_PATHS = [
  "/etc",
  "/proc",
  "/sys",
  "/dev",
  "/boot",
  "/root",
  "/var/run/docker.sock",
  "/usr",
  "/bin",
  "/sbin",
  "/lib",
];

/** Docker named-volume name: starts alphanumeric, then [a-zA-Z0-9_.-]. */
const NAMED_VOLUME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;

const refuse = (message: string): never => {
  throw new DomainError("BAD_REQUEST", message);
};

const assertSafeHostPath = (path: string): void => {
  if (path.includes("..")) refuse("Volume paths cannot contain '..'");
  const normalized = path.replace(/\/+$/g, "");
  const forbidden = FORBIDDEN_PATHS.find((f) => normalized === f || normalized.startsWith(`${f}/`));
  if (forbidden) refuse(`Cannot mount "${forbidden}" — sensitive system path`);
};

/**
 * Accepts `<source>:/container/path[:ro]`, where the source is an absolute
 * host path (bind mount) or a Docker named volume (e.g. "dk-app-data").
 */
export const assertValidVolume = (volume: string): void => {
  const parts = volume.split(":");
  if (parts.length < 2 || parts.length > 3) {
    refuse(
      `Invalid volume format: "${volume}". Use /host/path:/container/path or volume-name:/container/path`,
    );
  }
  const [source, containerPath] = parts as [string, string];

  if (!containerPath.startsWith("/") || containerPath.includes("..")) {
    refuse(`Container path must be absolute and free of '..': "${volume}"`);
  }
  if (source.startsWith("/")) assertSafeHostPath(source);
  else if (!NAMED_VOLUME_REGEX.test(source)) {
    refuse(`Invalid volume source: "${source}". Use an absolute host path or a Docker volume name`);
  }
};
