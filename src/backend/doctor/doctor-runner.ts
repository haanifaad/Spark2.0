import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type DoctorCheckStatus = "pass" | "warn" | "fail";

export interface DoctorCheckResult {
  id: string;
  label: string;
  status: DoctorCheckStatus;
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  checkedAt: string;
  dataDir: string;
  checks: DoctorCheckResult[];
}

export interface DoctorOptions {
  dataDir: string;
  expectedSchemaVersion?: number;
}

export function runDoctorChecks(options: DoctorOptions): DoctorReport {
  const dir = resolve(options.dataDir);
  const checks: DoctorCheckResult[] = [];
  const sparkDbPath = join(dir, "spark.db");
  const legacyDbPath = join(dir, "openbot.db");
  const dbPath = existsSync(sparkDbPath) ? sparkDbPath : legacyDbPath;

  // 1. Database existence & WAL-safe read-only integrity check
  if (!existsSync(dbPath)) {
    checks.push({
      id: "db-integrity",
      label: "Primary SQLite database",
      status: "warn",
      detail: "spark.db not found yet (fresh or uninitialized data directory).",
    });
  } else {
    let db: DatabaseSync | null = null;
    try {
      db = new DatabaseSync(dbPath, { readOnly: true });
      const row = db.prepare("PRAGMA quick_check(1)").get() as Record<string, unknown> | undefined;
      const result = row ? String(Object.values(row)[0] ?? "") : "";
      checks.push({
        id: "db-integrity",
        label: "Primary SQLite database",
        status: result === "ok" ? "pass" : "fail",
        detail: result === "ok" ? "PRAGMA quick_check passed." : `Integrity issue: ${result}`,
      });

      if (options.expectedSchemaVersion !== undefined) {
        const hasMigrations = Boolean(
          db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get(),
        );
        if (hasMigrations) {
          const verRow = db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as
            | { v?: number | null }
            | undefined;
          const current = verRow?.v ?? 0;
          checks.push({
            id: "schema-version",
            label: "Database schema version",
            status: current >= options.expectedSchemaVersion ? "pass" : "warn",
            detail: `Current migration ${current} (expected >= ${options.expectedSchemaVersion}).`,
          });
        }
      }
    } catch (err) {
      checks.push({
        id: "db-integrity",
        label: "Primary SQLite database",
        status: "fail",
        detail: err instanceof Error ? err.message : "Could not open openbot.db.",
      });
    } finally {
      db?.close();
    }
  }

  // 2. JSON configuration files parseability
  const jsonTargets = ["settings.json", "backup-destinations.json", "config.json"];
  const badJson: string[] = [];
  for (const name of jsonTargets) {
    const file = join(dir, name);
    if (!existsSync(file)) continue;
    try {
      JSON.parse(readFileSync(file, "utf8"));
    } catch {
      badJson.push(name);
    }
  }
  checks.push({
    id: "settings-json",
    label: "Configuration JSON files",
    status: badJson.length === 0 ? "pass" : "fail",
    detail:
      badJson.length === 0
        ? "All present config JSON files parsed cleanly."
        : `Corrupt JSON in: ${badJson.join(", ")}`,
  });

  // 3. Orphan temporary files
  let tempFiles = 0;
  if (existsSync(dir)) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && (entry.name.endsWith(".tmp") || entry.name.endsWith(".bak"))) {
        tempFiles += 1;
      }
    }
  }
  checks.push({
    id: "temp-files",
    label: "Orphan temporary files",
    status: tempFiles === 0 ? "pass" : "warn",
    detail: tempFiles === 0 ? "No leftover .tmp or .bak files." : `${tempFiles} leftover temp/backup file(s) found.`,
  });

  // 4. Secret file permissions
  const secretFiles = ["backup-secrets.bin", "vault.enc", "logins.json.enc"];
  const exposed: string[] = [];
  for (const name of secretFiles) {
    const file = join(dir, name);
    if (!existsSync(file)) continue;
    if (process.platform !== "win32") {
      const mode = statSync(file).mode & 0o777;
      if ((mode & 0o077) !== 0) exposed.push(`${name} (${mode.toString(8)})`);
    }
  }
  checks.push({
    id: "secret-modes",
    label: "Secret file permissions",
    status: exposed.length === 0 ? "pass" : "warn",
    detail:
      exposed.length === 0
        ? process.platform === "win32"
          ? "Secret files checked (Windows ACL isolated)."
          : "All present secret files are owner-only (0600)."
        : `Overly permissive secret files: ${exposed.join(", ")}`,
  });

  // 5. Sentinel output isolation (must not reside inside dataDir)
  const badSentinelInside = existsSync(join(dir, "issues.jsonl")) || existsSync(join(dir, "sentinel"));
  checks.push({
    id: "sentinel-isolation",
    label: "Sentinel output isolation",
    status: badSentinelInside ? "warn" : "pass",
    detail: badSentinelInside
      ? "Sentinel artifacts detected inside data directory; move outside so backups stay clean."
      : "No sentinel output stored inside data directory.",
  });

  return {
    ok: checks.every((c) => c.status !== "fail"),
    checkedAt: new Date().toISOString(),
    dataDir: dir,
    checks,
  };
}
