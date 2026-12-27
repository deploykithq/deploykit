import { generateApiToken } from "../../../../lib/api-tokens";

import type { TokenMaker } from "../../domain/token-maker";

export const randomTokenMaker: TokenMaker = {
  make() {
    const { token, hash, prefix } = generateApiToken();
    return { value: token, hash, prefix };
  },
};
