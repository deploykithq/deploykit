/** A template from outside the catalogue: pasted, or to be fetched. */
export type TemplateSource =
  { source: "inline"; spec: string; compose: string } | { source: "url"; url: string };

/** Port: the catalogue to browse. `TemplateCatalog` is the one to deploy from. */
export interface TemplateGallery<TList extends { source: string }, TTemplate> {
  /** Never fails: its `source` says if it is up to date, old or not there. */
  list(): Promise<TList>;
  find(templateId: string): Promise<TTemplate | null>;
  /** Where the catalogue comes from. */
  address(): string;
  /** Forgets what was kept, to read it again. */
  refresh(): Promise<{ cleared: number }>;
  /** Reads one without storing it. Refuses with BAD_REQUEST what is not a template. */
  read(source: TemplateSource): Promise<TTemplate>;
}
