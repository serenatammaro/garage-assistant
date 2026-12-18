import { defineConfig, devices } from "@playwright/test";
import nextEnv from "@next/env";

// The dev server may be protected by the optional site password (GA_SITE_PASSWORD in .env.local).
nextEnv.loadEnvConfig(process.cwd());
const sitePassword = process.env.GA_SITE_PASSWORD;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  // Own server on port 3101 with an in-memory database: the tests reset the demo data, and must
  // never touch the instance on port 3100 that people are using.
  use: { baseURL: "http://localhost:3101", channel: "chrome", locale: "it-IT", timezoneId: "Europe/Rome",
    ...(sitePassword ? { httpCredentials: { username: "e2e", password: sitePassword } } : {}) },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  webServer: {
    command: "next dev --port 3101",
    url: "http://localhost:3101",
    reuseExistingServer: false,
    timeout: 180_000,
    env: { GA_DB: "memory", NEXT_DIST_DIR: ".next-e2e", INTERNAL_SCHEDULER: "false" },
  },
});
