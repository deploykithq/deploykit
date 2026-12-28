import type { Actor } from "./actor";

export interface AuditEntry<TAction extends string, TResource extends string> {
  action: TAction;
  resourceType?: TResource;
  resourceId?: string;
  resourceName?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Records what an actor did. Must never throw: auditing cannot fail an action.
 *
 * A handler names the actions it records (`AuditLog<"project.create", "project">`),
 * and the adapter only satisfies it if the audit log knows them.
 */
export interface AuditLog<TAction extends string, TResource extends string> {
  record: (actor: Actor, entry: AuditEntry<TAction, TResource>) => Promise<void>;
}
