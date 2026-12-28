import type { StackMount } from "./stack.entity";

export interface TemplateDomain {
  service: string;
  host: string;
  port: number;
  path?: string;
}

/** A template with every variable given its value. Different every time. */
export interface ResolvedTemplate {
  domains: TemplateDomain[];
  environment: Record<string, string>;
  mounts: StackMount[];
  /** The generated values, by variable. */
  secrets: Record<string, string>;
}

export interface Template {
  id: string;
  version: string;
  composeFile: string;
  /** Whether it routes something, and so needs a hostname. */
  isRouted: boolean;
  /** Refuses with BAD_REQUEST if the template is malformed. */
  resolve(domain: string): ResolvedTemplate;
}

/** Port: the one-click templates. */
export interface TemplateCatalog {
  find(templateId: string): Promise<Template | null>;
}
