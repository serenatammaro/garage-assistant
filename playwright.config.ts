import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1,
  use: { baseURL: "http://localhost:3100", channel: "chrome", locale: "it-IT", timezoneId: "Europe/Rome" },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel: "chrome" } },
  ],
  webServer: { command: "npm run dev", url: "http://localhost:3100", reuseExistingServer: true, timeout: 120_000 },
});
