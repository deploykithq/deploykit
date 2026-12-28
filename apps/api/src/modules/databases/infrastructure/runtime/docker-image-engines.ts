import { DATABASE_IMAGES } from "@deploykit/shared";

import type { DatabaseEngines } from "@/modules/databases/domain/database-engines";

export const dockerImageEngines: DatabaseEngines = {
  defaultsOf: (type) => {
    const { image, defaultPort } = DATABASE_IMAGES[type];
    return { port: defaultPort, version: image.split(":")[1]! };
  },
};
