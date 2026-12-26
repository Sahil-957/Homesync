/** Shared by backup.mjs and restore.mjs. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { S3Client } from "@aws-sdk/client-s3";

export const BUCKET = "homesync-files";
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

/** Reads the addresses and keys that `neon deploy` or `neon env pull` wrote. */
export function readTarget(envFile) {
  const env = parseEnv(readFileSync(envFile, "utf8"));
  const databaseUrl = env.DATABASE_URL_UNPOOLED;
  if (!databaseUrl) throw new Error(`DATABASE_URL_UNPOOLED is missing from ${envFile}`);
  const s3 =
    env.AWS_ENDPOINT_URL_S3 &&
    new S3Client({
      endpoint: env.AWS_ENDPOINT_URL_S3,
      region: env.AWS_REGION,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
    });
  return { databaseUrl, s3 };
}

/** The pg package already checks certificates for "require". Saying so avoids its warning. */
export const nodeUrl = (url) => url.replace("sslmode=require", "sslmode=verify-full");

/** Passes the connection through the environment, so the password never shows in the process list. */
function connectionEnv(url) {
  const u = new URL(url);
  const env = { PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1) };
  if (u.searchParams.has("sslmode")) env.PGSSLMODE = u.searchParams.get("sslmode");
  if (u.searchParams.has("channel_binding")) env.PGCHANNELBINDING = u.searchParams.get("channel_binding");
  return env;
}

/** Runs pg_dump or pg_restore from PG_TOOLS_DIR, the usual HomeSync folder, or the PATH. */
export function pgTool(name, args, url) {
  const file = process.platform === "win32" ? `${name}.exe` : name;
  const folder = [process.env.PG_TOOLS_DIR, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "HomeSync", "pgsql", "bin")].find((dir) => dir && existsSync(path.join(dir, file)));
  const result = spawnSync(folder ? path.join(folder, file) : file, args, { encoding: "utf8", windowsHide: true, env: { ...process.env, ...(url && connectionEnv(url)) } });
  if (result.error) throw new Error(`${name} could not start. Install the PostgreSQL client tools, or set PG_TOOLS_DIR. (${result.error.code})`);
  if (result.status !== 0) throw new Error(`${name} failed: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
  return result.stdout;
}

/** Row counts of every table, to compare a copy with its original. */
export async function countRows(client) {
  const { rows } = await client.query("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
  const counts = {};
  for (const { name } of rows) counts[name] = (await client.query(`SELECT count(*)::int AS n FROM ${client.escapeIdentifier(name)}`)).rows[0].n;
  return counts;
}

/** Where an uploaded file lives inside a backup folder. */
export function filePath(folder, key) {
  const root = path.resolve(folder, "files");
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error(`Unexpected file name: ${key}`);
  return full;
}

const NAME = /^homesync-(\d{4})-(\d{2})-(\d{2})_(\d{4})\.dump$/;

/** Names of the database copies in a folder, newest first. */
export const listDumps = (folder) => (existsSync(folder) ? readdirSync(folder) : []).filter((name) => NAME.test(name)).sort().reverse();

/** Copies to delete: older than `days`, unless it is the newest of one of the last `months` months. */
export function expiredDumps(names, now, { days = 14, months = 12 } = {}) {
  const newestOfMonth = new Set();
  return names.filter((name) => NAME.test(name)).sort().reverse().filter((name, index) => {
    const [, year, month, day] = NAME.exec(name).map(Number);
    const firstSeen = !newestOfMonth.has(`${year}-${month}`);
    newestOfMonth.add(`${year}-${month}`);
    const ageInDays = (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(year, month - 1, day)) / 86_400_000;
    const ageInMonths = (now.getFullYear() - year) * 12 + now.getMonth() - (month - 1);
    return index > 0 && ageInDays > days && !(firstSeen && ageInMonths <= months);
  });
}
