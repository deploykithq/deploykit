import { mayChangeCode } from "@/modules/game-servers/application/game-server-finder";

import type { GameWorlds } from "@/modules/game-servers/domain/game-worlds";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { GetWorldQuery } from "./get-world.query";

export class GetWorldHandler<TInfo extends object> {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly worlds: GameWorlds<TInfo>,
  ) {}

  async execute({ actor, serverId }: GetWorldQuery): Promise<TInfo & { canEdit: boolean }> {
    const { server, role } = await this.finder.find(actor, serverId, "view");
    return { ...(await this.worlds.describe(server)), canEdit: mayChangeCode(actor, role) };
  }
}
