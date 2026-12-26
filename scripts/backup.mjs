/**
 * Saves a copy of the live database and every uploaded file. It only reads from the live site.
 *
 *   npm run backup                      saves to .local/backups
 *   npm run backup -- --to <folder>     saves somewhere else
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { parseArgs } from "node:util";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";
import { BUCKET, countRows, expiredDumps, filePath, listDumps, nodeUrl, pgTool, readTarget, sha256 } from "./backup-lib.mjs";

const { values: options } = parseArgs({ options: { to: { type: "string", default: ".local/backups" }, env: { type: "string", default: ".local/neon.env" }, attempts: { type: "string", default: "3" } } });
const folder = path.resolve(options.to);
mkdirSync(folder, { recursive: true });
const part = path.join(folder, "unfinished.dump");

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;

function log(text) {
  console.log(text);
  appendFileSync(path.join(folder, "backup-log.txt"), `${new Date().toLocaleString("sv-SE")}  ${text}\n`);
}

/** Writes beside the target first, so an interrupted run never leaves half a file under the real name. */
function save(target, data) {
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(`${target}.part`, data);
  renameSync(`${target}.part`, target);
}

async function backup() {
  const { databaseUrl, s3 } = readTarget(options.env);
  const now = new Date();
  const name = `homesync-${stamp(now)}`;
  const client = new pg.Client({ connectionString: nodeUrl(databaseUrl), connectionTimeoutMillis: 30_000 });
  let tables, files;
  await client.connect();
  try {
    // One frozen view of the database, shared with pg_dump, so the counts, file list and copy agree.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const snapshot = (await client.query("SELECT pg_export_snapshot() AS id")).rows[0].id;
    tables = await countRows(client);
    files = (await client.query('SELECT "storageKey" AS key, "sizeBytes" AS size, "sha256" FROM "DocumentVersion" ORDER BY 1')).rows;
    pgTool("pg_dump", ["--format=custom", "--no-owner", "--no-privileges", `--snapshot=${snapshot}`, `--file=${part}`], databaseUrl);
    await client.query("COMMIT");
  } finally {
    await client.end().catch(() => {});
  }
  const saved = pgTool("pg_restore", ["--list", part]).split("\n").filter((line) => / TABLE DATA public /.test(line)).length;
  if (saved !== Object.keys(tables).length) throw new Error(`The database copy has ${saved} tables instead of ${Object.keys(tables).length}`);
  renameSync(part, path.join(folder, `${name}.dump`));
  save(path.join(folder, `${name}.json`), JSON.stringify({ createdAt: now.toISOString(), tables, files }, null, 1));

  let added = 0;
  const problems = [];
  for (const file of files) {
    const target = filePath(folder, file.key);
    if (existsSync(target) && sha256(readFileSync(target)) === file.sha256) continue;
    try {
      if (!s3) throw new Error("the storage address is missing");
      const data = Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: file.key }))).Body.transformToByteArray());
      if (sha256(data) !== file.sha256) throw new Error("its contents do not match the original");
      save(target, data);
      added++;
    } catch (error) {
      problems.push(`${file.key}: ${error.message}`);
    }
  }
  if (problems.length) throw Object.assign(new Error(`${problems.length} uploaded file(s) could not be saved. ${problems.slice(0, 3).join("; ")}`), { databaseSaved: true });

  const old = expiredDumps(listDumps(folder), now);
  for (const dump of old) for (const file of [dump, dump.replace(/dump$/, "json")]) rmSync(path.join(folder, file), { force: true });
  const rows = Object.values(tables).reduce((sum, n) => sum + n, 0);
  log(`Saved ${name}.dump (${Math.ceil(statSync(path.join(folder, `${name}.dump`)).size / 1024)} KB, ${Object.keys(tables).length} tables, ${rows} rows). Files: ${files.length} safe, ${added} new.${old.length ? ` Removed ${old.length} old copies.` : ""}`);
}

/** Shows a Windows notification, because nobody reads a log until it is too late. */
function notify(text) {
  if (process.platform !== "win32") return;
  const script = `[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$nodes = $xml.GetElementsByTagName('text')
[void]$nodes.Item(0).AppendChild($xml.CreateTextNode('HomeSync backup had a problem'))
[void]$nodes.Item(1).AppendChild($xml.CreateTextNode($env:HOMESYNC_NOTICE))
$app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show((New-Object Windows.UI.Notifications.ToastNotification $xml))`;
  spawnSync("powershell.exe", ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true, env: { ...process.env, HOMESYNC_NOTICE: text.slice(0, 200) } });
}

// A laptop that has just woken up may not be online yet.
const attempts = Number(options.attempts);
for (let attempt = 1; attempt <= attempts; attempt++) {
  try {
    await backup();
    break;
  } catch (error) {
    rmSync(part, { force: true });
    log(`Attempt ${attempt} of ${attempts} failed: ${error.message}`);
    if (attempt === attempts || error.databaseSaved) {
      notify(error.message);
      process.exitCode = 1;
      break;
    }
    await wait(60_000);
  }
}
