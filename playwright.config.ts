import { defineConfig, devices } from "@playwright/test";
import nextEnv from "@next/env";

// The dev server may be protected by the optional site password (GA_SITE_PASSWORD in .env.local).
nextEnv.loadEnvConfig(process.cwd());
const sitePassword = process.env.GA_SITE_PASSWORD;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: { baseURL: "http://localhost:3100", channel: "chrome", locale: "it-IT", timezoneId: "Europe/Rome",
    ...(sitePassword ? { httpCredentials: { username: "e2e", password: sitePassword } } : {}) },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  webServer: { command: "npm run dev", url: "http://localhost:3100", reuseExistingServer: true, timeout: 120_000 },
});
