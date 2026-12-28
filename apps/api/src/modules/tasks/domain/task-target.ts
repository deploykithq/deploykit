/** The one service a command runs in. */
export interface TaskTarget {
  kind: "application" | "compose" | "database";
  id: string;
  /** Which of a stack's services. Set for stacks and for nothing else. */
  serviceName?: string;
}

/** The same, as tasks and runs keep it: exactly one id is set. */
export interface TaskOwner {
  applicationId: string | null;
  composeServiceId: string | null;
  databaseId: string | null;
  serviceName: string | null;
}

export const ownerOf = ({ kind, id, serviceName }: TaskTarget): TaskOwner => ({
  applicationId: kind === "application" ? id : null,
  composeServiceId: kind === "compose" ? id : null,
  databaseId: kind === "database" ? id : null,
  serviceName: kind === "compose" ? (serviceName ?? null) : null,
});

export const targetOf = (owner: TaskOwner): TaskTarget => {
  if (owner.applicationId) return { kind: "application", id: owner.applicationId };
  if (owner.composeServiceId) {
    return {
      kind: "compose",
      id: owner.composeServiceId,
      serviceName: owner.serviceName ?? "",
    };
  }
  return { kind: "database", id: owner.databaseId! };
};
