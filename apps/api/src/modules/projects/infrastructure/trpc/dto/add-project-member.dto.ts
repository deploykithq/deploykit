import { z } from "zod";
import { UserRole } from "@deploykit/shared";

import { byProjectIdDto } from "./project-id.dto";

export const addProjectMemberDto = byProjectIdDto.extend({
  userId: z.string().uuid(),
  role: UserRole,
});
