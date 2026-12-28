import { getTemplate } from "@/modules/compose/infrastructure/catalogue/template-catalog";
import { resolveTemplateSpec } from "@/shared/infrastructure/registry/template-variables";
import { DomainError } from "@/shared/domain/errors";

import type { Template, TemplateCatalog } from "@/modules/compose/domain/template-catalog";

export const registryTemplateCatalog: TemplateCatalog = {
  async find(templateId): Promise<Template | null> {
    const template = await getTemplate(templateId);
    if (!template) return null;
    const { spec, compose } = template;
    return {
      id: spec.id,
      version: spec.version,
      composeFile: compose,
      isRouted: spec.domains.length > 0,
      resolve(domain) {
        try {
          const { domains, env, mounts, secrets } = resolveTemplateSpec(spec, { domain });
          return { domains, environment: env, mounts, secrets };
        } catch (err) {
          throw new DomainError(
            "BAD_REQUEST",
            `Template "${spec.id}" is malformed: ${(err as Error).message}`,
          );
        }
      },
    };
  },
};
