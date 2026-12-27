import type { RunningService } from "@/modules/monitoring/domain/running-service";

/** All at once. One that fails is logged, and does not stop the others. */
export const forEachService = async (
  job: string,
  services: RunningService[],
  run: (service: RunningService) => Promise<void>,
): Promise<void> => {
  await Promise.all(
    services.map((service) =>
      run(service).catch((err: Error) =>
        console.error(`[${job}] ${service.type} "${service.name}":`, err.message),
      ),
    ),
  );
};
