/** Prepares the test database: applies migrations, then empties it so every run starts the same. */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";
import pg from "pg";

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) {
  console.error("Set TEST_DATABASE_URL to a database with “test” in its name. Its contents are deleted before every run.");
  process.exit(1);
}

execFileSync(process.execPath, [path.resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
});

const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query("SELECT format('%I', tablename) AS name FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'");
await client.query(`TRUNCATE ${rows.map((r) => r.name).join(", ")} CASCADE`);
await client.end();
