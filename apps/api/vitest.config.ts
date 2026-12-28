import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // The same as `paths` in `tsconfig.json`.
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@test": resolve(import.meta.dirname, "test"),
    },
  },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Some modules want one as they load. It leads nowhere, so that no test can
    // reach a real database, nor depends on there being a `.env`.
    env: { DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" },
  },
});
