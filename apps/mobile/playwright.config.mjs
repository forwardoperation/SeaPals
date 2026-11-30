import { defineConfig } from "@playwright/test";

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const tablet = { viewport: { width: 1024, height: 768 }, hasTouch: true };

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    // Playwright creates its own temporary profile. Never attach to a user's
    // running Chrome, CDP port, cookies, tabs, or profile directory.
    headless: true,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone", use: { ...phone, channel: "chrome" } },
    { name: "tablet", use: { ...tablet, channel: "chrome" } },
    { name: "webkit-phone", use: { ...phone, browserName: "webkit" } },
    { name: "webkit-tablet", use: { ...tablet, isMobile: true, browserName: "webkit" } },
  ],
});
