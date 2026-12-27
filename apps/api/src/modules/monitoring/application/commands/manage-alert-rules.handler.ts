import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate, isGlobalAdmin } from "@/shared/domain/project-role";
import { createAlertRule } from "@/modules/monitoring/domain/alert-rule";

import type { Actor } from "@/shared/application/actor";
import type {
  AlertRule,
  AlertRuleChanges,
  NewAlertRule,
} from "@/modules/monitoring/domain/alert-rule";
import type { AlertRuleRepository } from "@/modules/monitoring/domain/alert-rule.repository";
import type { ServiceAccess } from "@/modules/monitoring/domain/service-access";

const ruleNotFound = () => new DomainError("NOT_FOUND", "Alert rule not found");

/** Takes an operator of the service's project; the router asks for the global role too. */
export class ManageAlertRulesHandler {
  constructor(
    private readonly access: ServiceAccess,
    private readonly rules: AlertRuleRepository,
  ) {}

  async create(actor: Actor, input: NewAlertRule): Promise<AlertRule> {
    const role = await this.access.roleOn(actor.user, input.serviceId);
    if (!role) throw new DomainError("NOT_FOUND", "Service not found");
    assertCanOperate(role);
    const rule = createAlertRule(input);
    await this.rules.add(rule);
    return rule;
  }

  async update(actor: Actor, id: string, changes: AlertRuleChanges): Promise<AlertRule> {
    const rule = await this.rules.findById(id);
    if (!rule) throw ruleNotFound();
    // An admin may still turn off a rule whose service is gone.
    if (!isGlobalAdmin(actor.user)) {
      const role = await this.access.roleOn(actor.user, rule.serviceId);
      if (!role) throw ruleNotFound();
      assertCanOperate(role);
    }
    const updated = await this.rules.update(id, changes);
    if (!updated) throw ruleNotFound();
    return updated;
  }
}
