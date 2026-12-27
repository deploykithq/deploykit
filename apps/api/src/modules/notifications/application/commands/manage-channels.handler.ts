import { createChannel } from "@/modules/notifications/domain/channel";
import { channelNotFound } from "@/modules/notifications/application/channel-guard";

import type { Actor } from "@/shared/application/actor";
import type { AuditLog } from "@/shared/application/audit.port";
import type { Channel, ChannelChanges, NewChannel } from "@/modules/notifications/domain/channel";
import type { ChannelRepository } from "@/modules/notifications/domain/channel.repository";
import type { ChannelGuard } from "@/modules/notifications/application/channel-guard";

export type ChannelAudit = AuditLog<
  "notification.create" | "notification.update" | "notification.delete",
  "notification_channel"
>;

export class ManageChannelsHandler {
  constructor(
    private readonly guard: ChannelGuard,
    private readonly channels: ChannelRepository,
    private readonly audit: ChannelAudit,
  ) {}

  async create(actor: Actor, input: NewChannel): Promise<Channel> {
    await this.guard.assertCanManage(actor, input.projectId);
    const channel = createChannel(input);
    await this.channels.add(channel);
    await this.record(actor, "notification.create", channel, {
      type: channel.type,
      events: channel.events,
    });
    return channel;
  }

  async update(actor: Actor, channelId: string, changes: ChannelChanges): Promise<Channel> {
    await this.guard.find(actor, channelId);
    const channel = await this.save(channelId, changes);
    await this.record(actor, "notification.update", channel);
    return channel;
  }

  async toggle(actor: Actor, channelId: string): Promise<Channel> {
    const { enabled } = await this.guard.find(actor, channelId);
    return this.save(channelId, { enabled: !enabled });
  }

  /** Deleting one that is already gone is not an error. */
  async delete(actor: Actor, channelId: string): Promise<void> {
    const channel = await this.channels.findById(channelId);
    if (channel) await this.guard.assertCanManage(actor, channel.projectId);
    await this.channels.delete(channelId);
    await this.record(actor, "notification.delete", { id: channelId, name: channel?.name });
  }

  private async save(channelId: string, changes: ChannelChanges): Promise<Channel> {
    const channel = await this.channels.update(channelId, changes);
    if (!channel) throw channelNotFound();
    return channel;
  }

  private record(
    actor: Actor,
    action: "notification.create" | "notification.update" | "notification.delete",
    channel: { id: string; name?: string },
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.record(actor, {
      action,
      resourceType: "notification_channel",
      resourceId: channel.id,
      resourceName: channel.name,
      metadata,
    });
  }
}
