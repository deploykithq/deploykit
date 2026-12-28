import { pruneAllServers, pruneServerImages } from "./image-cleaner";

import type { CleanupResultI } from "./image-cleaner";
import type { ImageCleaner } from "@/modules/servers/domain/image-cleaner";

export const dockerImageCleaner: ImageCleaner<CleanupResultI> = {
  clean: (serverId, { keep, dryRun }) => pruneServerImages({ serverId, keep, dryRun }),
  cleanAll: ({ keep, dryRun }) => pruneAllServers({ keep, dryRun }),
};
