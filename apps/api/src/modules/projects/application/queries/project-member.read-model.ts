export interface ProjectMemberView {
  id: string;
  projectId: string;
  userId: string;
  role: string;
  email: string;
  globalRole: string;
  createdAt: Date;
}

/** Port: members together with the user behind each of them. */
export interface ProjectMemberReadModel {
  /** In joining order. */
  list(projectId: string): Promise<ProjectMemberView[]>;
}
