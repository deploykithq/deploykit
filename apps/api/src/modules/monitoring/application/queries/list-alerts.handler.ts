import { canOperate, isGlobalAdmin } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { ProjectRole } from "@/shared/domain/project-role";
import type { AlertRule } from "@/modules/monitoring/domain/alert-rule";
import type { AlertRuleRepository } from "@/modules/monitoring/domain/alert-rule.repository";
import type { ServiceAccess } from "@/modules/monitoring/domain/service-access";
import type { AlertReadModel, AlertTotals } from "./alert.read-model";

/** Everyone is shown the alerts of their own projects, and admins all of them. */
export class ListAlertsHandler<TEvent> {
  constructor(
    private readonly projects: ProjectAccess,
    private readonly services: ServiceAccess,
    private readonly ruleRepository: AlertRuleRepository,
    private readonly alerts: AlertReadModel<TEvent>,
  ) {}

  /** Where a rule sends its alerts may be a secret, so only operators are told. */
  async rules(
    actor: Actor,
    filter: { serviceId?: string; serviceType?: string },
  ): Promise<AlertRule[]> {
    const rules = await this.ruleRepository.list(filter, await this.scopeOf(actor));
    if (isGlobalAdmin(actor.user)) return rules;

    const roles = new Map<string, ProjectRole | null>();
    for (const { serviceId } of rules) {
      if (!roles.has(serviceId)) {
        roles.set(serviceId, await this.services.roleOn(actor.user, serviceId));
      }
    }
    return rules.map((rule) =>
      canOperate(roles.get(rule.serviceId) ?? null) ? rule : { ...rule, channelConfig: null },
    );
  }

  async events(
    actor: Actor,
    filter: { serviceId?: string; onlyOpen?: boolean },
    limit: number,
  ): Promise<TEvent[]> {
    return this.alerts.recent(filter, await this.scopeOf(actor), limit);
  }

  async totals(actor: Actor): Promise<AlertTotals> {
    return this.alerts.totals(await this.scopeOf(actor));
  }

  private async scopeOf({ user }: Actor): Promise<string[] | null> {
    return isGlobalAdmin(user) ? null : this.projects.memberProjectIds(user);
  }
}
