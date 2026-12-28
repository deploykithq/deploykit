import { SshKey } from "@/modules/servers/domain/ssh-key.entity";

import type { SecretBox } from "@/shared/domain/secret-box";
import type { KeyMaker } from "@/modules/servers/domain/key-maker";
import type { PublicSshKey } from "@/modules/servers/domain/ssh-key.entity";
import type { SshKeyRepository } from "@/modules/servers/domain/ssh-key.repository";
import type { SshKeyAudit } from "@/modules/servers/application/server-audit";
import type { CreateSshKeyCommand } from "./create-ssh-key.command";

export class CreateSshKeyHandler {
  constructor(
    private readonly keys: SshKeyRepository,
    private readonly maker: KeyMaker,
    private readonly secretBox: SecretBox,
    private readonly audit: SshKeyAudit,
  ) {}

  async execute(command: CreateSshKeyCommand): Promise<PublicSshKey> {
    const { actor, name, description, privateKey } = command;
    const key = SshKey.create({
      // Derived rather than asked for, so that the two halves always match.
      ...this.maker.publicHalfOf(privateKey),
      name,
      description,
      privateKey: this.secretBox.seal(privateKey.trim()),
      createdBy: actor.user.id,
    });
    await this.keys.save(key);
    await this.audit.record(actor, {
      action: "ssh_key.create",
      resourceType: "ssh_key",
      resourceId: key.id,
      resourceName: key.name,
      metadata: { type: key.type, fingerprint: key.fingerprint },
    });
    return key.toPublic();
  }
}
