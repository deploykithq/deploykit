/** Somewhere to send what happens. Without a project, it hears of all of them. */
export interface Channel {
  id: string;
  projectId: string | null;
  name: string;
  /** discord | slack | telegram | email | webhook */
  type: string;
  /** What its type needs to deliver. It may hold secrets. */
  config: Record<string, string>;
  /** Those it is told about. */
  events: string[];
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NewChannel = Pick<Channel, "name" | "type" | "config" | "events" | "enabled"> & {
  projectId: string | null;
};

export type ChannelChanges = Partial<Pick<Channel, "name" | "config" | "events" | "enabled">>;

export const createChannel = (input: NewChannel): Channel => {
  const now = new Date();
  return { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
};
