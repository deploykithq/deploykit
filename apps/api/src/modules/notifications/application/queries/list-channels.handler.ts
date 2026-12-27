import type { Actor } from "../../../../shared/application/actor";
import type { Channel } from "../../domain/channel";
import type { ChannelRepository } from "../../domain/channel.repository";
import type { ChannelGuard } from "../channel-guard";

export class ListChannelsHandler {
  constructor(
    private readonly guard: ChannelGuard,
    private readonly channels: ChannelRepository,
  ) {}

  async execute(actor: Actor, projectId: string | null): Promise<Channel[]> {
    await this.guard.assertCanManage(actor, projectId);
    return this.channels.listOf(projectId);
  }
}
