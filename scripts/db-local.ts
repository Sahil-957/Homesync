/**
 * Runs a real PostgreSQL server for local development and tests, without Docker.
 * Data lives in .local/pgdata. Keep this running in its own terminal.
 */
import "dotenv/config";
import { existsSync } from "node:fs";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const databaseDir = path.resolve(".local/pgdata");
const port = Number(process.env.LOCAL_PG_PORT ?? 54329);

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

async function main() {
  if (!existsSync(path.join(databaseDir, "PG_VERSION"))) await pg.initialise();
  await pg.start();

  const client = pg.getPgClient();
  await client.connect();
  for (const name of ["homesync", "homesync_test"]) {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (!rowCount) await client.query(`CREATE DATABASE ${name}`);
  }
  await client.end();
  console.log(`PostgreSQL is ready on port ${port} (databases: homesync, homesync_test). Press Ctrl+C to stop.`);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await pg.stop();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error("Could not start the local PostgreSQL server:", error);
  process.exit(1);
});
