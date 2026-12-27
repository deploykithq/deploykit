import { canOperate } from "../../../../shared/domain/project-role";
import { serviceRole } from "../../../projects/projects.api";

/**
 * A shell is arbitrary execution, so it takes both roles: operator on the
 * instance, and on the project that owns the container. That is found by the
 * label of its service, which every replica has.
 */
export const terminalAccess = async (
  user: { id: string; role: string },
  labels: Record<string, string>,
  containerId: string,
): Promise<"ok" | "not_found" | "forbidden"> => {
  if (user.role !== "admin" && user.role !== "operator") return "forbidden";
  const role = await serviceRole(user, labels["deploykit.service"] || containerId);
  if (!role) return "not_found";
  return canOperate(role) ? "ok" : "forbidden";
};
