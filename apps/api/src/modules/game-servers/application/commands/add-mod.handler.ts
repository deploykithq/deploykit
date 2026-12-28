import { DomainError } from "@/shared/domain/errors";
import { createMod, pickVersion } from "@/modules/game-servers/domain/mod";

import type { Mod, ModProject, ModVersion } from "@/modules/game-servers/domain/mod";
import type { ModCatalog, RequiredMods } from "@/modules/game-servers/domain/mod-catalog";
import type { ModRepository } from "@/modules/game-servers/domain/mod.repository";
import type { GameServerAudit } from "@/modules/game-servers/application/game-server-audit";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { AddModCommand } from "./add-mod.command";

export interface AddedMod {
  mod: Mod;
  required: Omit<RequiredMods, "items"> & { added: Mod[]; enabled: Mod[] };
}

/**
 * Adds a mod with what it requires: a missing one is added and a disabled one
 * enabled. What cannot be added, or told, is reported and does not stop it.
 */
export class AddModHandler {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly mods: ModRepository,
    private readonly catalog: ModCatalog,
    private readonly audit: GameServerAudit,
  ) {}

  async execute(command: AddModCommand): Promise<AddedMod> {
    const { actor, serverId, source, ref, versionId } = command;
    const server = await this.finder.findModdable(actor, serverId);

    const project = await this.catalog.findProject(server.game, source, ref);
    if (project.kind === "modpack") {
      throw new DomainError(
        "BAD_REQUEST",
        `${project.name} is a modpack: choose it as the server's modpack instead`,
      );
    }
    const filter = await this.catalog.filterFor(server);
    const { projectId } = project;
    const versions = await this.catalog.versionsOf(server.game, source, projectId, filter);
    const version = pickVersion(versions, versionId, project.name, filter);
    const { items, ...required } = await this.catalog.requiredBy(
      server.game,
      source,
      projectId,
      filter,
    );

    const present = (await this.mods.listOf(server.id)).filter((mod) => mod.source === source);
    const find = (id: string) => present.find((mod) => mod.projectId === id);
    if (find(projectId)) {
      throw new DomainError("CONFLICT", `${project.name} is already on this server`);
    }

    const create = (project: ModProject, version: ModVersion) =>
      createMod(server.id, project, version, filter.kind, actor.user.id);
    const mod = create(project, version);
    const { added, enabled } = await this.mods.add(mod, {
      missing: items
        .filter((item) => !find(item.project.projectId))
        .map((item) => create(item.project, item.version)),
      disabled: items
        .map((item) => find(item.project.projectId))
        .filter((found): found is Mod => found !== undefined && !found.enabled),
    });

    await this.audit.record(actor, server, "game_server.mod_add", {
      source: mod.source,
      projectId: mod.projectId,
      name: mod.name,
      version: mod.versionLabel,
      ...(added.length > 0 && { requiredAdded: added.map((m) => m.name) }),
      ...(enabled.length > 0 && { requiredEnabled: enabled.map((m) => m.name) }),
    });
    return { mod, required: { ...required, added, enabled } };
  }
}
