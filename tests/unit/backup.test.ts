import { describe, expect, it } from "vitest";
import { expiredDumps, filePath } from "../../scripts/backup-lib.mjs";

const day = (date: string, time = "1645") => `homesync-${date}_${time}.dump`;
const now = new Date(2026, 11, 26, 16, 45);

describe("old database copies", () => {
  it("keeps every copy from the last 14 days", () => {
    expect(expiredDumps([day("2026-12-12"), day("2026-12-20"), day("2026-12-26", "0900"), day("2026-12-26")], now)).toEqual([]);
  });

  it("then keeps only the newest of each month, for 12 months", () => {
    const names = [day("2025-11-30"), day("2025-12-30"), day("2026-10-03"), day("2026-10-31"), day("2026-12-01"), day("2026-12-11"), day("2026-12-26")];
    expect(expiredDumps(names, now)).toEqual([day("2026-12-11"), day("2026-12-01"), day("2026-10-03"), day("2025-11-30")]);
  });

  it("never deletes the newest copy, however old it is", () => {
    expect(expiredDumps([day("2023-01-05"), day("2023-01-04")], now)).toEqual([day("2023-01-04")]);
  });

  it("ignores every other file", () => {
    expect(expiredDumps(["backup-log.txt", "notes.dump", "homesync-2020-01-01_0000.json", day("2026-12-26")], now)).toEqual([]);
  });
});

it("refuses a file name that would leave the backup folder", () => {
  expect(() => filePath("backups", "../../secret.txt")).toThrow("Unexpected file name");
});
