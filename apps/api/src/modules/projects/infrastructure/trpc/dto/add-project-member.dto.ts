import { UserRole } from "@deploykit/shared";
import { z } from "zod";

import { byProjectIdDto } from "./project-id.dto";

export const addProjectMemberDto = byProjectIdDto.extend({
  userId: z.string().uuid(),
  role: UserRole,
});
