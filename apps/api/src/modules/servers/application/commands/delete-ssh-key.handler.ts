import { DomainError } from "@/shared/domain/errors";
import { findSshKey } from "@/modules/servers/application/find";

import type { SshKeyRepository } from "@/modules/servers/domain/ssh-key.repository";
import type { SshKeyAudit } from "@/modules/servers/application/server-audit";
import type { DeleteSshKeyCommand } from "./delete-ssh-key.command";

export class DeleteSshKeyHandler {
  constructor(
    private readonly keys: SshKeyRepository,
    private readonly audit: SshKeyAudit,
  ) {}

  async execute({ actor, keyId }: DeleteSshKeyCommand): Promise<void> {
    const key = await findSshKey(this.keys, keyId);
    // The database refuses as well, but could not name the servers.
    const users = await this.keys.serversUsing(key.id);
    if (users.length > 0) {
      throw new DomainError(
        "CONFLICT",
        `This key is in use by: ${users.join(", ")}. Detach it from those servers first.`,
      );
    }
    await this.keys.delete(key.id);
    await this.audit.record(actor, {
      action: "ssh_key.delete",
      resourceType: "ssh_key",
      resourceId: key.id,
      resourceName: key.name,
      metadata: { type: key.type, fingerprint: key.fingerprint },
    });
  }
}
