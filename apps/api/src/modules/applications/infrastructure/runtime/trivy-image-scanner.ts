import { scanConfig, scanImage } from "./trivy-scanner";

import type { ImageScanner } from "@/modules/applications/domain/image-scanner";

export const trivyImageScanner: ImageScanner = {
  isOnByDefault: scanConfig.enabledByDefault,

  async scan(imageTag, onLog) {
    const { timeoutMs } = scanConfig;
    const { status, summary, top } = await scanImage({ imageTag, onLog, timeoutMs });
    return { status, results: { summary, top, scannedAt: Date.now() } };
  },
};
