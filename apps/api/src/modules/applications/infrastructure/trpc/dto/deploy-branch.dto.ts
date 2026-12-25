import { z } from "zod";

import { byIdDto } from "./application-id.dto";

export const deployBranchDto = byIdDto.extend({ branch: z.string().min(1).max(100) });
