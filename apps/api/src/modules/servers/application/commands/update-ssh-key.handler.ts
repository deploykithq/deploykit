import { findSshKey } from "../find";

import type { PublicSshKey } from "../../domain/ssh-key.entity";
import type { SshKeyRepository } from "../../domain/ssh-key.repository";
import type { SshKeyAudit } from "../server-audit";
import type { UpdateSshKeyCommand } from "./update-ssh-key.command";

export class UpdateSshKeyHandler {
  constructor(
    private readonly keys: SshKeyRepository,
    private readonly audit: SshKeyAudit,
  ) {}

  async execute({ actor, keyId, changes }: UpdateSshKeyCommand): Promise<PublicSshKey> {
    const key = await findSshKey(this.keys, keyId);
    key.describe(changes);
    await this.keys.save(key);
    await this.audit.record(actor, {
      action: "ssh_key.update",
      resourceType: "ssh_key",
      resourceId: key.id,
      resourceName: key.name,
      metadata: { ...changes },
    });
    return key.toPublic();
  }
}
