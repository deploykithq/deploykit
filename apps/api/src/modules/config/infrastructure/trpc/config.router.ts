import { adminProcedure, protectedProcedure, router } from "@/trpc";
import {
  exportInstanceDto,
  exportProjectDto,
  importDto,
} from "@/modules/config/infrastructure/trpc/dto/config.dto";

import type { ExportConfigHandler } from "@/modules/config/application/commands/export-config.handler";
import type { ImportConfigHandler } from "@/modules/config/application/commands/import-config.handler";
import type { ImportOutcome } from "@/modules/config/domain/config-documents";

interface ConfigHandlersI<TPlan extends ImportOutcome> {
  export: ExportConfigHandler;
  import: ImportConfigHandler<TPlan>;
}

/**
 * Exports are mutations because they may carry every secret: the web would
 * keep the answer of a query in memory, and a read-only token may call one.
 */
export const createConfigRouter = <TPlan extends ImportOutcome>(handlers: ConfigHandlersI<TPlan>) =>
  router({
    exportInstance: adminProcedure
      .input(exportInstanceDto)
      .mutation(({ ctx, input }) => handlers.export.instance(ctx, input.includeSecrets)),

    exportProject: protectedProcedure
      .input(exportProjectDto)
      .mutation(({ ctx, input }) =>
        handlers.export.project(ctx, input.projectId, input.includeSecrets),
      ),

    import: adminProcedure
      .input(importDto)
      .mutation(({ ctx, input }) =>
        handlers.import.execute(ctx, { ...input, secrets: input.secrets || null }),
      ),
  });
