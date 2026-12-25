import { z } from "zod";

import { byIdDto } from "./database-id.dto";

export const backupFileDto = byIdDto.extend({ filename: z.string().min(1) });
