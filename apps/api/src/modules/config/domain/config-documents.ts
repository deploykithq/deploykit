export interface ExportedConfig {
  /** Fit to be committed: it names the secrets, without their values. */
  manifest: string;
  /** Their values, only if they were asked for. */
  secrets: string | null;
  warnings: string[];
  counts: Record<
    "projects" | "applications" | "databases" | "stacks" | "domains" | "tasks",
    number
  >;
}

export interface ImportRequest {
  manifest: string;
  secrets: string | null;
  dryRun: boolean;
  /** What to do with a service whose server does not exist here. */
  onMissingServer: "fail" | "local";
}

/** What the handler has to know of a plan to record it. */
export interface ImportOutcome {
  /** False if it was only a plan, or had errors. */
  applied: boolean;
  counts: Record<"create" | "skip" | "skip-exists", number>;
  secretsProvided: boolean;
  missingSecrets: unknown[];
  warnings: unknown[];
}

/** Port: the configuration as documents. */
export interface ConfigDocuments<TPlan extends ImportOutcome> {
  /** Of these projects, or of the whole instance if null. */
  export(projectIds: string[] | null, includeSecrets: boolean): Promise<ExportedConfig>;
  /** Refuses with BAD_REQUEST a document it cannot read. */
  import(request: ImportRequest): Promise<TPlan>;
}
