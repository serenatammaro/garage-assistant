import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 60000,
    env: { GA_DB: "memory", SESSION_SECRET: "test-secret-test-secret-test-secret", WHATSAPP_APP_SECRET: "demo-app-secret" },
  },
});
