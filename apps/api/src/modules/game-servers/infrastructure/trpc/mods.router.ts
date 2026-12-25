import {
  addGameModSchema,
  applyGameModsSchema,
  gameModSearchForGameSchema,
  gameModSearchSchema,
  gameModVersionsSchema,
  removeGameModSchema,
  setGameModpackSchema,
  updateGameModSchema,
} from "@deploykit/shared";

import { operatorProcedure, protectedProcedure, router } from "../../../../trpc";
import { AddModCommand } from "../../application/commands/add-mod.command";
import { ApplyModsCommand } from "../../application/commands/apply-mods.command";
import { RemoveModCommand } from "../../application/commands/remove-mod.command";
import { SetModpackCommand } from "../../application/commands/set-modpack.command";
import { UpdateModCommand } from "../../application/commands/update-mod.command";
import { CheckModUpdatesQuery } from "../../application/queries/check-mod-updates.query";
import { ListModSourcesQuery } from "../../application/queries/list-mod-sources.query";
import { ListModVersionsQuery } from "../../application/queries/list-mod-versions.query";
import { ListModsQuery } from "../../application/queries/list-mods.query";
import { SearchModpacksQuery } from "../../application/queries/search-modpacks.query";
import { SearchModsQuery } from "../../application/queries/search-mods.query";
import { sourcesForGameDto } from "./dto/game-id.dto";
import { byIdDto } from "./dto/game-server-id.dto";

import type { AddModHandler } from "../../application/commands/add-mod.handler";
import type { ApplyModsHandler } from "../../application/commands/apply-mods.handler";
import type { RemoveModHandler } from "../../application/commands/remove-mod.handler";
import type { SetModpackHandler } from "../../application/commands/set-modpack.handler";
import type { UpdateModHandler } from "../../application/commands/update-mod.handler";
import type { CheckModUpdatesHandler } from "../../application/queries/check-mod-updates.handler";
import type { ListModSourcesHandler } from "../../application/queries/list-mod-sources.handler";
import type { ListModVersionsHandler } from "../../application/queries/list-mod-versions.handler";
import type { ListModsHandler } from "../../application/queries/list-mods.handler";
import type { SearchModpacksHandler } from "../../application/queries/search-modpacks.handler";
import type { SearchModsHandler } from "../../application/queries/search-mods.handler";

export interface ModHandlersI {
  sources: ListModSourcesHandler;
  search: SearchModsHandler;
  searchModpacks: SearchModpacksHandler;
  versions: ListModVersionsHandler;
  list: ListModsHandler;
  checkUpdates: CheckModUpdatesHandler;
  add: AddModHandler;
  update: UpdateModHandler;
  remove: RemoveModHandler;
  setModpack: SetModpackHandler;
  apply: ApplyModsHandler;
}

export const createModsRouter = (handlers: ModHandlersI) =>
  router({
    sources: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.sources.execute(new ListModSourcesQuery(ctx, input.id))),

    sourcesForGame: protectedProcedure
      .input(sourcesForGameDto)
      .query(({ input }) => handlers.sources.forGame(input.gameId)),

    search: protectedProcedure
      .input(gameModSearchSchema)
      .query(({ ctx, input: { id, ...search } }) =>
        handlers.search.execute(new SearchModsQuery(ctx, id, search)),
      ),

    searchModpacks: protectedProcedure
      .input(gameModSearchForGameSchema)
      .query(({ ctx, input: { gameId, ...search } }) =>
        handlers.searchModpacks.execute(new SearchModpacksQuery(ctx, gameId, search)),
      ),

    versions: protectedProcedure
      .input(gameModVersionsSchema)
      .query(({ ctx, input: { id, ...input } }) =>
        handlers.versions.execute(new ListModVersionsQuery(ctx, { serverId: id, ...input })),
      ),

    list: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) => handlers.list.execute(new ListModsQuery(ctx, input.id))),

    checkUpdates: protectedProcedure
      .input(byIdDto)
      .query(({ ctx, input }) =>
        handlers.checkUpdates.execute(new CheckModUpdatesQuery(ctx, input.id)),
      ),

    add: operatorProcedure
      .input(addGameModSchema)
      .mutation(({ ctx, input }) =>
        handlers.add.execute(
          new AddModCommand(ctx, input.id, input.source, input.ref, input.versionId),
        ),
      ),

    update: operatorProcedure
      .input(updateGameModSchema)
      .mutation(({ ctx, input: { id, modId, ...changes } }) =>
        handlers.update.execute(new UpdateModCommand(ctx, id, modId, changes)),
      ),

    remove: operatorProcedure.input(removeGameModSchema).mutation(async ({ ctx, input }) => {
      await handlers.remove.execute(new RemoveModCommand(ctx, input.id, input.modId));
      return { ok: true };
    }),

    setModpack: operatorProcedure
      .input(setGameModpackSchema)
      .mutation(({ ctx, input }) =>
        handlers.setModpack.execute(new SetModpackCommand(ctx, input.id, input.modpack)),
      ),

    // Not `apply`: tRPC reserves that name.
    applyChanges: operatorProcedure
      .input(applyGameModsSchema)
      .mutation(({ ctx, input }) =>
        handlers.apply.execute(new ApplyModsCommand(ctx, input.id, input.safetyBackup)),
      ),
  });
