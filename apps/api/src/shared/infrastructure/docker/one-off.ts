/** A container that runs one command and is gone. */
export interface OneOffSpecI {
  image: string;
  name: string;
  cmd: string[];
  env: string[];
  labels: Record<string, string>;
  volumes?: string[];
  networkName: string;
  cpuMillicores?: number;
  memoryMb?: number;
  timeoutMs: number;
}

/** How a container that ran one command ended. */
export interface OneOffResultI {
  exitCode: number;
  containerId: string | null;
  timedOut: boolean;
}

/**
 * Turn a failure to start a one-off into something worth showing a user.
 *
 * Every one-off runs `/bin/sh -lc`, so an image without a shell — distroless,
 * scratch, many Go images — cannot run one at all. Docker reports that as an
 * OCI runtime error about "unable to start container process", which says
 * nothing actionable. Anything else is passed through unchanged.
 */
export const explainStartFailure = (err: unknown, image: string): string => {
  const raw = String((err as Error)?.message ?? err);
  if (
    /OCI runtime create failed|executable file not found|no such file or directory|exec format error/i.test(
      raw,
    )
  ) {
    return (
      `Could not run a command in "${image}": the image appears to have no /bin/sh. ` +
      `DeployKit runs every command through a shell, so the image needs one — ` +
      `an Alpine- or Debian-based image has it, a distroless or scratch image does not. ` +
      `(Docker said: ${raw})`
    );
  }
  return raw;
};
