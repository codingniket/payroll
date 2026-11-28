import { defineConfig } from "@playwright/test";
import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
loadEnvConfig(process.cwd());
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
process.env.PAYROLL_TEST_SCHEMA ??= `payroll_test_${randomUUID().replaceAll("-", "")}`;
export default defineConfig({
  testDir: "./tests/e2e", workers: 1, fullyParallel: false, timeout: 120000,
  globalSetup: "./tests/e2e/setup.ts", globalTeardown: "./tests/e2e/teardown.ts",
  use: { baseURL: "http://127.0.0.1:3200", headless: true, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: { command: "npm run start -- --port 3200 --hostname 127.0.0.1", url: "http://127.0.0.1:3200", reuseExistingServer: false, timeout: 60000 },
});
