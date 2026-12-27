import {
  fetchTemplateFromUrl,
  getTemplate,
  listTemplates,
  parseTemplate,
  refreshCatalog,
  registryUrl,
} from "@/modules/compose/infrastructure/catalogue/template-catalog";
import { DomainError } from "@/shared/domain/errors";

import type { TemplateT } from "@deploykit/shared";
import type { CatalogListI } from "@/modules/compose/infrastructure/catalogue/template-catalog";
import type { TemplateGallery } from "@/modules/compose/domain/template-gallery";

export const registryTemplateGallery: TemplateGallery<CatalogListI, TemplateT> = {
  list: () => listTemplates(),
  find: (templateId) => getTemplate(templateId),
  address: () => registryUrl(),
  refresh: () => refreshCatalog(),
  async read(from) {
    try {
      return from.source === "inline"
        ? parseTemplate(from.spec, from.compose)
        : await fetchTemplateFromUrl(from.url);
    } catch (err) {
      const { message } = err as Error;
      throw new DomainError("BAD_REQUEST", message || "Could not read that template");
    }
  },
};
