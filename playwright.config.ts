import { defineConfig } from "@playwright/test";
const port = 3104;
export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  use: {
    baseURL: `http://localhost:${port}`,
    launchOptions: {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : { channel: "chrome" }),
    },
  },
  webServer: {
    command: `npm run start -- --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    env: {
      LIBRARY_CONFIG_FILE: ".env.example",
      AUTH_SECRET: "browser-test-secret-is-at-least-32-characters",
      AUTH_OWNER_EMAIL: "reader@example.com",
      AUTH_TRUST_HOST: "true",
    },
  },
  reporter: "list",
});
