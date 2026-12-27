import { buildTraefikLabels } from "../../../lib/traefik";

import type { AppSpec, ContainerHost, ImageHost } from "./docker-host";

export const SHARED_NETWORK = "deploykit-network";

/**
 * Every replica has the same Traefik labels, so Traefik shares the requests
 * among them. Only the name differs, and the first one has the plain name.
 */
export const deployApp = async (
  host: Pick<ContainerHost, "createAndStart" | "removeServiceContainers"> &
    Pick<ImageHost, "prepareImage">,
  { name, image, domains, replicas = 1, skipPull, ...app }: AppSpec,
): Promise<string> => {
  const labels: Record<string, string> = {
    ...buildTraefikLabels(name, domains),
    "deploykit.managed": "true",
    ...app.labels,
  };
  // While what runs now is still there.
  await host.prepareImage(image, { skipPull });
  // All of them, or with fewer replicas than before some would be left.
  const serviceId = labels["deploykit.service"];
  if (serviceId) await host.removeServiceContainers(serviceId);

  const start = (containerName: string) =>
    host.createAndStart({
      name: containerName,
      image,
      env: app.env,
      labels,
      networkName: SHARED_NETWORK,
      volumes: app.volumes,
      skipPull,
      cpuMillicores: app.cpuMillicores,
      memoryMb: app.memoryMb,
    });
  const first = await start(name);
  for (let i = 1; i < replicas; i++) await start(`${name}-r${i}`);
  return first;
};
