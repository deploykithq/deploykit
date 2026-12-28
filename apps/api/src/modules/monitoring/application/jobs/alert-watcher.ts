import { isBreached, valueFor } from "@/modules/monitoring/domain/alert-rule";
import { alertOf } from "@/modules/monitoring/domain/alerts";

import type { AlertRule } from "@/modules/monitoring/domain/alert-rule";
import type { AlertRuleRepository } from "@/modules/monitoring/domain/alert-rule.repository";
import type { AlertNews, AlertRepository } from "@/modules/monitoring/domain/alerts";
import type { Usage } from "@/modules/monitoring/domain/metrics";
import type { RunningService } from "@/modules/monitoring/domain/running-service";
import type { Turns } from "@/modules/monitoring/domain/turns";

/** Raises the alerts a measure calls for, and ends those it proves over. */
export class AlertWatcher {
  constructor(
    private readonly rules: AlertRuleRepository,
    private readonly alerts: AlertRepository,
    private readonly cooldowns: Turns,
    private readonly news: AlertNews,
  ) {}

  async check(service: RunningService, usage: Usage): Promise<void> {
    for (const rule of await this.rules.listEnabled(service.id)) {
      const value = valueFor(rule, usage);
      if (isBreached(rule, value)) await this.raise(rule, service, value);
      else await this.resolve(rule);
    }
  }

  private async raise(rule: AlertRule, service: RunningService, value: number): Promise<void> {
    if (!(await this.cooldowns.take(rule.id, rule.cooldownMinutes * 60))) return;
    const alert = alertOf(rule, service, value);
    try {
      await this.alerts.add(alert);
    } catch (err) {
      await this.cooldowns.giveBack(rule.id); // Nobody knows of it yet.
      throw err;
    }
    await this.news.raised(rule, alert);
  }

  private async resolve(rule: AlertRule): Promise<void> {
    const open = await this.alerts.findOpen(rule.id);
    if (!open) return;
    await this.alerts.resolve(open);
    await this.news.resolved(rule, open);
  }
}
