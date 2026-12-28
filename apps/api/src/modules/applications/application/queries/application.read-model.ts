/** The columns this layer looks at. */
export interface ApplicationDetail {
  projectId: string;
  /** Sealed. */
  envVars: string | null;
}

/**
 * Port: applications and deployments as clients see them. A query changes
 * nothing, so it reads a view directly instead of rebuilding entities.
 *
 * The views' shape is the adapter's, hence the type parameters. They must
 * never contain a source token or webhook secret, not even encrypted.
 */
export interface ApplicationReadModel<TDetail extends ApplicationDetail, TDeployment, TPreview> {
  /** With its domains and deployments. */
  findDetail(id: string): Promise<TDetail | null>;
  /** Newest first. */
  listDeployments(applicationId: string, limit: number): Promise<TDeployment[]>;
  /** Newest first, each with its domains and latest deployment. */
  listPreviews(parentId: string): Promise<TPreview[]>;
}
