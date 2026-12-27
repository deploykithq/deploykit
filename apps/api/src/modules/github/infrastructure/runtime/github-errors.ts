import { GitHubApiError } from "../../../../services/github-client";
import { DomainError } from "../../../../shared/domain/errors";

/** Runs it, telling the user what GitHub said if it fails. */
export const askingGithub = async <T>(fallback: string, ask: () => Promise<T>): Promise<T> => {
  try {
    return await ask();
  } catch (err) {
    if (err instanceof GitHubApiError) {
      const code = err.status === 404 ? "NOT_FOUND" : "BAD_REQUEST";
      throw new DomainError(code, `GitHub: ${err.message}`);
    }
    throw new DomainError("BAD_REQUEST", (err as Error)?.message || fallback);
  }
};
