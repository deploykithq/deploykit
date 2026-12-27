import { adminProcedure, router } from "../../../../trpc";
import { listAuditDto } from "./dto/audit.dto";
import { toDate } from "./to-date";

import type { AuditReadModel } from "../../application/queries/audit.read-model";

export const createAuditRouter = <TEntry>(views: AuditReadModel<TEntry>) =>
  router({
    list: adminProcedure
      .input(listAuditDto)
      .query(({ input: { page, from, to, ...filter } }) =>
        views.list({ ...filter, from: toDate(from), to: toDate(to) }, page),
      ),

    stats: adminProcedure.query(() => views.totals()),
  });
