import { UserRole } from "@deploykit/shared";

import { byIdDto } from "./project-id.dto";

export const updateProjectMemberRoleDto = byIdDto.extend({ role: UserRole });
