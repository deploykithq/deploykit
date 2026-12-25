import { mayChangeCode } from "../game-server-finder";

import type { GameWorlds } from "../../domain/game-worlds";
import type { GameServerFinder } from "../game-server-finder";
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
