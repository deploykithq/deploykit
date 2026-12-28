import type { TokenSecret } from "./api-token";

/** Port: makes API tokens nobody can guess. */
export interface TokenMaker {
  make(): TokenSecret;
}
