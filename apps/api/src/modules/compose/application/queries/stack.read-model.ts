import type { StackMount } from "@/modules/compose/domain/stack.entity";

/** What `GetStackHandler` has to know of a detail to hide its secrets. */
export interface StackDetail {
  composeFile: string;
  /** Sealed: see `SecretBox`. */
  envVars: string | null;
  mounts: StackMount[] | null;
}

/**
 * Port: stacks as clients see them. Each adapter picks the shape of its views;
 * summaries leave out what a stack is made of.
 */
export interface StackReadModel<TSummary, TDetail extends StackDetail, TDeployment> {
  /** All three, newest first. */
  listAll(): Promise<TSummary[]>;
  listByProjects(projectIds: string[]): Promise<TSummary[]>;
  listDeployments(stackId: string, limit: number): Promise<TDeployment[]>;
  find(stackId: string): Promise<TDetail | null>;
}
