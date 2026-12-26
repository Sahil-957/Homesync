/**
 * Tests a backup, or loads one into a new, empty database.
 *
 *   npm run backup:check -- --from <folder>
 *       Restores the newest copy into a throwaway database on this computer and compares it.
 *   npm run backup:restore -- --from <folder> --env <file>
 *       Restores into the database and bucket named in <file>. It refuses a database that is not empty.
 *
 * Add --dump <name> to use an older copy.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";
import { BUCKET, countRows, filePath, listDumps, nodeUrl, pgTool, readTarget, sha256 } from "./backup-lib.mjs";

const { values: options } = parseArgs({ options: { check: { type: "boolean", default: false }, from: { type: "string", default: ".local/backups" }, env: { type: "string" }, dump: { type: "string" } } });
const TYPES = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

async function load(url, folder, dump, manifest) {
  const client = new pg.Client({ connectionString: nodeUrl(url), connectionTimeoutMillis: 30_000 });
  await client.connect();
  try {
    if (Object.keys(await countRows(client)).length) throw new Error("That database is not empty, so nothing was changed. Restore into a new, empty one.");
    pgTool("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${new URL(url).pathname.slice(1)}`, path.join(folder, dump)], url);
    const restored = await countRows(client);
    const names = new Set([...Object.keys(manifest.tables), ...Object.keys(restored)]);
    const wrong = [...names].filter((name) => manifest.tables[name] !== restored[name]);
    if (wrong.length) throw new Error(`These tables do not match the original: ${wrong.join(", ")}`);
    console.log(`Database: ${names.size} tables and ${Object.values(restored).reduce((sum, n) => sum + n, 0)} rows match the original.`);
  } finally {
    await client.end().catch(() => {});
  }
}

/** Starts a small PostgreSQL server in a temporary folder, using the copy installed for local development. */
async function withThrowawayDatabase(work) {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const { initdb, pg_ctl } = await import(`@embedded-postgres/${platform}-${process.arch}`);
  const port = await new Promise((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const free = probe.address().port;
      probe.close(() => resolve(free));
    });
  });
  const temp = mkdtempSync(path.join(tmpdir(), "homesync-check-"));
  const data = path.join(temp, "data");
  const password = randomUUID();
  const run = (program, args) => {
    // The server inherits these streams, so waiting on a pipe would never end.
    const { status, error } = spawnSync(program, args, { stdio: "ignore", windowsHide: true });
    if (status !== 0) throw error ?? new Error(`${path.basename(program)} ${args[0]} failed`);
  };
  try {
    writeFileSync(path.join(temp, "password"), password);
    run(initdb, ["-D", data, "-U", "postgres", "--auth=scram-sha-256", `--pwfile=${path.join(temp, "password")}`, "--encoding=UTF8", "--locale=C", "--no-sync"]);
    run(pg_ctl, ["start", "-w", "-D", data, "-l", path.join(temp, "log"), "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`]);
    try {
      await work(`postgresql://postgres:${password}@127.0.0.1:${port}/postgres`);
    } finally {
      run(pg_ctl, ["stop", "-w", "-m", "fast", "-D", data]);
    }
  } finally {
    try {
      rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      console.error(`Could not remove the temporary folder ${temp}. You can delete it.`);
    }
  }
}

async function main() {
  const folder = path.resolve(options.from);
  const dump = options.dump ?? listDumps(folder)[0];
  if (!dump) throw new Error(`There are no database copies in ${folder}`);
  if (!options.check && !options.env) throw new Error("Say where to restore with --env <file>, or use --check to only test the backup.");
  const manifest = JSON.parse(readFileSync(path.join(folder, dump.replace(/dump$/, "json")), "utf8"));

  const bad = manifest.files.filter(({ key, sha256: expected }) => !existsSync(filePath(folder, key)) || sha256(readFileSync(filePath(folder, key))) !== expected);
  if (bad.length) throw new Error(`${bad.length} of ${manifest.files.length} uploaded files are missing or damaged in the backup: ${bad.slice(0, 3).map((f) => f.key).join(", ")}`);
  console.log(`Testing ${dump}, saved ${new Date(manifest.createdAt).toLocaleString("en-IN")}.`);
  console.log(`Files: all ${manifest.files.length} are present and undamaged.`);

  if (options.check) {
    await withThrowawayDatabase((url) => load(url, folder, dump, manifest));
    console.log("This backup can be restored.");
  } else {
    const { databaseUrl, s3 } = readTarget(options.env);
    if (manifest.files.length && !s3) throw new Error(`The storage address is missing from ${options.env}, so nothing was changed.`);
    await load(databaseUrl, folder, dump, manifest);
    let uploaded = 0;
    for (const { key, size } of manifest.files) {
      const existing = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key })).catch((error) => { if (error.$metadata?.httpStatusCode === 404) return null; throw error; });
      if (existing?.ContentLength === size) continue;
      await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: readFileSync(filePath(folder, key)), ContentType: TYPES[path.extname(key)] ?? "application/octet-stream" }));
      uploaded++;
    }
    console.log(`Uploaded ${uploaded} files. Check the balances and latest expenses before pointing the live site here.`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
