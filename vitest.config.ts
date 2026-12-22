import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "rules", include: ["packages/**/*.test.ts", "apps/web/**/*.test.ts", "apps/api/test/db-rules.test.ts"] } },
      { test: { name: "api", include: ["apps/api/test/**/*.api.test.ts"], fileParallelism: false, testTimeout: 15_000, hookTimeout: 30_000 } },
    ],
  },
});
