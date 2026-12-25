import { DomainError } from "../../../../shared/domain/errors";
import { mayChangeCode } from "../game-server-finder";

import type { GameImages, ImageCheck } from "../../domain/game-images";
import type { GameServerFinder } from "../game-server-finder";
import type { RateLimiter } from "../rate-limiter";
import type { CheckImageQuery } from "./check-image.query";

export class CheckImageHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly limiter: RateLimiter,
    private readonly images: GameImages,
  ) {}

  async execute({ actor, serverId }: CheckImageQuery): Promise<ImageCheck & { canEdit: boolean }> {
    const { server, role } = await this.finder.find(actor, serverId, "view");
    // Each check asks the image registry.
    if (await this.limiter.isLimited(`image-check:${actor.user.id}`, 10, 60_000)) {
      throw new DomainError("TOO_MANY_REQUESTS", "Too many checks, wait a minute");
    }
    return { ...(await this.images.check(server)), canEdit: mayChangeCode(actor, role) };
  }
}
