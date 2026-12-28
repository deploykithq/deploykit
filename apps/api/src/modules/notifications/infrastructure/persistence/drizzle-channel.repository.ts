import { desc, eq, isNull } from "drizzle-orm";

import { notificationChannels } from "@/db/schema/index";

import type { DB } from "@/db/index";
import type { Channel, ChannelChanges } from "@/modules/notifications/domain/channel";
import type { ChannelRepository } from "@/modules/notifications/domain/channel.repository";

export class DrizzleChannelRepository implements ChannelRepository {
  constructor(private readonly db: DB) {}

  async findById(id: string): Promise<Channel | null> {
    const row = await this.db.query.notificationChannels.findFirst({
      where: eq(notificationChannels.id, id),
    });
    return row ?? null;
  }

  listOf(projectId: string | null): Promise<Channel[]> {
    return this.db.query.notificationChannels.findMany({
      where: projectId
        ? eq(notificationChannels.projectId, projectId)
        : isNull(notificationChannels.projectId),
      orderBy: [desc(notificationChannels.createdAt)],
    });
  }

  async add(channel: Channel): Promise<void> {
    await this.db.insert(notificationChannels).values(channel);
  }

  async update(id: string, changes: ChannelChanges): Promise<Channel | null> {
    const [row] = await this.db
      .update(notificationChannels)
      .set({ ...changes, updatedAt: new Date() })
      .where(eq(notificationChannels.id, id))
      .returning();
    return row ?? null;
  }

  async delete(id: string): Promise<void> {
    await this.db.delete(notificationChannels).where(eq(notificationChannels.id, id));
  }
}
