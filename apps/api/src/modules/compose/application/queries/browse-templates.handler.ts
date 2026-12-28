import { DomainError } from "@/shared/domain/errors";

import type { TemplateGallery } from "@/modules/compose/domain/template-gallery";

/** Templates hold no secrets, only how to make them: anyone may see them. */
export class BrowseTemplatesHandler<TList extends { source: string }, TTemplate> {
  constructor(private readonly gallery: TemplateGallery<TList, TTemplate>) {}

  async find(templateId: string): Promise<TTemplate> {
    const template = await this.gallery.find(templateId);
    if (!template) throw new DomainError("NOT_FOUND", "Template not found");
    return template;
  }

  async registry(): Promise<{ url: string; source: TList["source"] }> {
    const { source } = await this.gallery.list();
    return { url: this.gallery.address(), source };
  }
}
