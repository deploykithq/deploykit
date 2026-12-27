import { generateApiToken } from "./api-tokens";

import type { TokenMaker } from "@/modules/accounts/domain/token-maker";

export const randomTokenMaker: TokenMaker = {
  make() {
    const { token, hash, prefix } = generateApiToken();
    return { value: token, hash, prefix };
  },
};
