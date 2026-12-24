export type ProjectRole = "admin" | "operator" | "viewer";

const ROLE_LEVEL: Record<ProjectRole, number> = { admin: 3, operator: 2, viewer: 1 };

/** Global admins are admin of every project and cannot be downgraded in one. */
export const isGlobalAdmin = (user: { role: string }): boolean => user.role === "admin";

// A null role means no access to the project at all.
export const canView = (role: ProjectRole | null): boolean => role !== null;

export const canOperate = (role: ProjectRole | null): boolean =>
  role !== null && ROLE_LEVEL[role] >= ROLE_LEVEL.operator;

export const isAdmin = (role: ProjectRole | null): boolean => role === "admin";

export const canViewSecrets = (role: ProjectRole | null): boolean =>
  role === "admin" || role === "operator";
