import type { Actor } from "../../../../shared/application/actor";
import type { AuditLog } from "../../../../shared/application/audit.port";
import type { ModKeys, ModKeyStatus } from "../../domain/mod-keys";

export class SetModKeyHandler<TKey extends string> {
  constructor(
    private readonly keys: ModKeys<TKey>,
    private readonly audit: AuditLog<"settings.update", "settings">,
  ) {}

  async execute(actor: Actor, key: TKey, value: string | null): Promise<ModKeyStatus> {
    if (value !== null) await this.keys.check(key, value);
    await this.keys.set(key, value, actor.user.id);
    await this.audit.record(actor, {
      action: "settings.update",
      resourceType: "settings",
      resourceName: key,
      metadata: { cleared: value === null },
    });
    return this.keys.statusOf(key);
  }
}
