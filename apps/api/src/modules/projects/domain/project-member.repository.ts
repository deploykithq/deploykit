import type { ProjectMember } from "./project-member.entity";

export interface ProjectMemberRepository {
  findById(id: string): Promise<ProjectMember | null>;
  findByUser(projectId: string, userId: string): Promise<ProjectMember | null>;
  save(member: ProjectMember): Promise<void>;
  delete(id: string): Promise<void>;
}
