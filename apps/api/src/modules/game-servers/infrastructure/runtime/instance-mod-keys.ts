import { setSetting, settingStatus } from "./instance-settings";
import {
  ModSourceError,
  validateModKey,
} from "@/modules/game-servers/infrastructure/catalogues/mod-sources/index";
import { DomainError } from "@/shared/domain/errors";

import type { GameModKeyT } from "@deploykit/shared";
import type { ModKeys } from "@/modules/game-servers/domain/mod-keys";

export const instanceModKeys: ModKeys<GameModKeyT> = {
  statusOf: (key) => settingStatus(key),
  async check(key, value) {
    try {
      await validateModKey(key, value);
    } catch (err) {
      if (!(err instanceof ModSourceError)) throw err;
      const message = err.code === "UNAUTHORIZED" ? "The provider rejected this key" : err.message;
      throw new DomainError("BAD_REQUEST", message);
    }
  },
  set: (key, value, userId) => setSetting(key, value, userId),
};
