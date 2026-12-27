import { DomainError } from "@/shared/domain/errors";
import { assertCanOperate } from "@/shared/domain/project-role";

import type { Actor } from "@/shared/application/actor";
import type { ProjectAccess } from "@/shared/domain/project-access";
import type { Channel } from "@/modules/notifications/domain/channel";
import type { ChannelRepository } from "@/modules/notifications/domain/channel.repository";

export const channelNotFound = () => new DomainError("NOT_FOUND", "Notification channel not found");

/**
 * Even reading a channel takes an operator, since it may hold secrets: of its
 * project or, for the instance's, by the global role.
 */
export class ChannelGuard {
  constructor(
    private readonly access: ProjectAccess,
    private readonly channels: ChannelRepository,
  ) {}

  async assertCanManage(actor: Actor, projectId: string | null): Promise<void> {
    if (projectId) {
      assertCanOperate(await this.access.roleIn(actor.user, projectId));
    } else if (!["admin", "operator"].includes(actor.user.role)) {
      throw new DomainError("FORBIDDEN", "Operator access required");
    }
  }

  async find(actor: Actor, channelId: string): Promise<Channel> {
    const channel = await this.channels.findById(channelId);
    if (!channel) throw channelNotFound();
    await this.assertCanManage(actor, channel.projectId);
    return channel;
  }
}
