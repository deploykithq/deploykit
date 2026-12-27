import type { Channel, ChannelChanges } from "./channel";

/** Port: where notification channels are kept. */
export interface ChannelRepository {
  findById(id: string): Promise<Channel | null>;
  /** Of the project, or of the instance if null. Newest first. */
  listOf(projectId: string | null): Promise<Channel[]>;
  add(channel: Channel): Promise<void>;
  /** Null if there is no such channel. */
  update(id: string, changes: ChannelChanges): Promise<Channel | null>;
  delete(id: string): Promise<void>;
}
