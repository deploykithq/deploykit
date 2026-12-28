import { GAME_MOD_KEYS, setGameModKeySchema } from "@deploykit/shared";

import { adminProcedure, router } from "@/trpc";

import type { GameModKeyT } from "@deploykit/shared";
import type { SetModKeyHandler } from "@/modules/game-servers/application/commands/set-mod-key.handler";
import type { ModKeys, ModKeyStatus } from "@/modules/game-servers/domain/mod-keys";

/** A key is never given back, not even to an admin. */
export const createSettingsRouter = (
  keys: ModKeys<GameModKeyT>,
  setKey: SetModKeyHandler<GameModKeyT>,
) =>
  router({
    modKeys: router({
      status: adminProcedure.query(async (): Promise<Record<string, ModKeyStatus>> =>
        Object.fromEntries(
          await Promise.all(
            GAME_MOD_KEYS.map(async (key) => [key, await keys.statusOf(key)] as const),
          ),
        ),
      ),

      set: adminProcedure
        .input(setGameModKeySchema)
        .mutation(({ ctx, input }) => setKey.execute(ctx, input.key, input.value)),
    }),
  });
