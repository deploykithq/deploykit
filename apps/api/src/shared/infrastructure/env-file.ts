import { resolve } from "path";
import { config } from "dotenv";

/**
 * Loads the `.env` of the repository. Import it first in whatever reads the
 * environment as it loads: ESM runs imports before the file that has them.
 */
config({ path: resolve(import.meta.dirname, "../../../../../.env") });
