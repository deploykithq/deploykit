import type { Mod } from "./mod";

export type ModChanges = Partial<Pick<Mod, "enabled" | "versionId" | "versionLabel">>;

export interface ModRepository {
  /** By name. */
  listOf(serverId: string): Promise<Mod[]>;
  /** Only if it is that server's. */
  find(serverId: string, modId: string): Promise<Mod | null>;
  /**
   * Adds a mod along with what it requires: `missing` ones are added too and
   * `disabled` ones enabled, all or nothing. Refuses with CONFLICT if the
   * server has the mod; a required one added meanwhile is left out.
   */
  add(
    mod: Mod,
    required: { missing: Mod[]; disabled: Mod[] },
  ): Promise<{ added: Mod[]; enabled: Mod[] }>;
  update(modId: string, changes: ModChanges): Promise<Mod>;
  delete(modId: string): Promise<void>;
}
