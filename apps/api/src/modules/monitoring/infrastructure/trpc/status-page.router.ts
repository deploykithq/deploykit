import { publicProcedure, router } from "../../../../trpc";
import { statusPageDto } from "./dto/status-page.dto";

import type { GetStatusPageHandler } from "../../application/queries/get-status-page.handler";

export const createStatusPageRouter = (page: GetStatusPageHandler) =>
  router({
    getPublic: publicProcedure.input(statusPageDto).query(({ input }) => page.execute(input.slug)),
  });
