import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    fsModuleCache: false,
    testTimeout: 30000,
  },
});
