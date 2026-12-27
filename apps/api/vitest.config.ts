import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // Some modules want one as they load. It leads nowhere, so that no test can
    // reach a real database, nor depends on there being a `.env`.
    env: { DATABASE_URL: "postgresql://nobody@127.0.0.1:1/none" },
  },
});
