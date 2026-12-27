import { pruneAllServers, pruneServerImages } from "../../../../services/image-cleaner";

import type { CleanupResultI } from "../../../../services/image-cleaner";
import type { ImageCleaner } from "../../domain/image-cleaner";

export const dockerImageCleaner: ImageCleaner<CleanupResultI> = {
  clean: (serverId, { keep, dryRun }) => pruneServerImages({ serverId, keep, dryRun }),
  cleanAll: ({ keep, dryRun }) => pruneAllServers({ keep, dryRun }),
};
