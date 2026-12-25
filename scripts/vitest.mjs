/**
 * Runs Vitest from the project's canonical path. On Windows, a lowercase drive
 * letter in the working directory makes Vitest load itself twice and fail.
 */
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

const root = realpathSync.native(process.cwd());
const bin = path.join(root, "node_modules", "vitest", "vitest.mjs");
spawn(process.execPath, [bin, ...process.argv.slice(2)], { cwd: root, stdio: "inherit" }).on("exit", (code) =>
  process.exit(code ?? 1),
);
