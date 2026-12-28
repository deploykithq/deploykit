import { taskTargetSchema } from "@deploykit/shared";
import { z } from "zod";

export const listTasksDto = z.object({ target: taskTargetSchema });
