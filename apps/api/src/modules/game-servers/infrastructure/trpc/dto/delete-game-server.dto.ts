import { z } from "zod";

import { byIdDto } from "./game-server-id.dto";

export const deleteGameServerDto = byIdDto.extend({ deleteData: z.boolean().default(false) });
