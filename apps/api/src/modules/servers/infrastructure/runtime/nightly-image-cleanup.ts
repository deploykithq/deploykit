import type { ImageCleaner } from "@/modules/servers/domain/image-cleaner";
import type { CleanupResultI } from "./image-cleaner";

/** The last ones of each application stay, to go back to. */
const KEEP = 3;

export const cleanImagesNightly = async (images: ImageCleaner<CleanupResultI>): Promise<void> => {
  const results = await images.cleanAll({ keep: KEEP, dryRun: false });
  for (const { serverName, imagesRemoved, bytesFreed, errors } of results) {
    const freed = (bytesFreed / 1024 / 1024).toFixed(1);
    console.log(`[image-cleanup] ${serverName}: ${imagesRemoved} image(s), ~${freed} MB`);
    if (errors.length > 0) console.warn(`[image-cleanup] ${serverName}:`, errors);
  }
};
