import { z } from "zod";

import { byIdDto } from "./game-server-id.dto";

export const updateImageDto = byIdDto.extend({ safetyBackup: z.boolean().default(true) });
