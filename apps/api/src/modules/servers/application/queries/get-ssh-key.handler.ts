import { sshKeyNotFound } from "@/modules/servers/application/find";

import type { ServerReadModel } from "./server.read-model";

export class GetSshKeyHandler<TKey> {
  constructor(private readonly views: ServerReadModel<unknown, unknown, TKey>) {}

  async execute(keyId: string): Promise<TKey> {
    const key = await this.views.findKey(keyId);
    if (!key) throw sshKeyNotFound();
    return key;
  }
}
