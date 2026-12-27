import { z } from "zod";

import { byIdDto } from "./id.dto";

export const resetPasswordDto = byIdDto.extend({ newPassword: z.string().min(8) });
