import { DomainError } from "../../../../shared/domain/errors";
import { createAlertRule } from "../../domain/alert-rule";

import type { AlertRule, AlertRuleChanges, NewAlertRule } from "../../domain/alert-rule";
import type { AlertRuleRepository } from "../../domain/alert-rule.repository";

export class ManageAlertRulesHandler {
  constructor(private readonly rules: AlertRuleRepository) {}

  async create(input: NewAlertRule): Promise<AlertRule> {
    const rule = createAlertRule(input);
    await this.rules.add(rule);
    return rule;
  }

  async update(id: string, changes: AlertRuleChanges): Promise<AlertRule> {
    const rule = await this.rules.update(id, changes);
    if (!rule) throw new DomainError("NOT_FOUND", "Alert rule not found");
    return rule;
  }
}
