import "dotenv/config";
import path from "node:path";
import { defineConfig } from "vitest/config";

const testDatabase = process.env.TEST_DATABASE_URL ?? "";
if (testDatabase && !/test/i.test(new URL(testDatabase).pathname)) {
  throw new Error("TEST_DATABASE_URL must point to a database with “test” in its name.");
}

const shared = {
  resolve: {
    alias: {
      "@": path.resolve("src"),
      // The guard only means something inside the Next.js bundler.
      "server-only": path.resolve("tests/empty.ts"),
    },
  },
};

export default defineConfig({
  test: {
    maxWorkers: 4,
    env: {
      DATABASE_URL: testDatabase || "postgresql://not-configured/test",
      APP_URL: "http://localhost:3000",
      AUTH_SECRET: "test-secret-that-is-at-least-32-characters",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: ".local/test-uploads",
    },
    projects: [
      { ...shared, extends: true, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        ...shared,
        extends: true,
        test: { name: "integration", include: ["tests/integration/**/*.test.ts"], testTimeout: 20_000, hookTimeout: 20_000 },
      },
    ],
  },
});
