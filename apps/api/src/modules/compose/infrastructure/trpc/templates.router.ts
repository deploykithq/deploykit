import { adminProcedure, operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import { importTemplateDto, templateIdDto } from "./dto/template.dto";

import type { BrowseTemplatesHandler } from "../../application/queries/browse-templates.handler";
import type { TemplateGallery } from "../../domain/template-gallery";

/** Looking only: `compose.deployFromTemplate` deploys one, and checks the project. */
export const createTemplatesRouter = <TList extends { source: string }, TTemplate>(
  gallery: TemplateGallery<TList, TTemplate>,
  browse: BrowseTemplatesHandler<TList, TTemplate>,
) =>
  router({
    list: protectedProcedure.query(() => gallery.list()),

    byId: protectedProcedure.input(templateIdDto).query(({ input }) => browse.find(input.id)),

    registry: adminProcedure.query(() => browse.registry()),

    refreshCatalog: adminProcedure.mutation(() => gallery.refresh()),

    // The client gets it back and sends it to `compose.create`.
    import: operatorProcedure.input(importTemplateDto).mutation(({ input }) => gallery.read(input)),
  });
