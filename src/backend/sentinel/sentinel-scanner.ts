import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { redactText } from "@spark/logging";
import { databaseRows, optionalNumberColumn, optionalStringColumn, requiredStringColumn } from "../database/database-rows";

export type SentinelIssueKind = "tool_error" | "retry_loop" | "cost" | "queue_wait" | "routing_failover";
export type SentinelIssueOrigin = "harness" | "external";
export type SentinelSeverity = "high" | "medium" | "low";

export interface SentinelIssue {
  sig: string;
  kind: SentinelIssueKind;
  title: string;
  origin: SentinelIssueOrigin;
  severity: SentinelSeverity;
  tool?: string;
  agentId?: string;
  threadId?: string;
  turnId?: string;
  firstAt: number;
  lastAt: number;
  count: number;
  evidenceRef: { source: string; id: string };
}

export interface SentinelScanOptions {
  dataDir: string;
  outDir: string;
  queueWaitSeconds?: number;
  costThresholdUsd?: number;
}

export interface SentinelScanResult {
  scannedAt: number;
  outDir: string;
  newOccurrences: number;
  totalIssues: number;
  issues: SentinelIssue[];
}

interface SentinelStateFile {
  version: 1;
  seenOccurrences: string[];
  lastScanAt: number;
}

const MAX_SEEN_OCCURRENCES = 5_000;

export function normalizeIssueText(raw: string): string {
  const scrubbed = redactText(raw)
    .replace(/https?:\/\/\S+/gi, "<url>")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "<email>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<hex>")
    .replace(/[A-Za-z]:\\[^\s"'`]+/g, "<path>")
    .replace(/(?:\/[\w.-]+){2,}/g, "<path>")
    .replace(/"[^"\n]{1,120}"|'[^'\n]{1,120}'/g, "<str>")
    .replace(/\b\d+(?:\.\d+)?\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim();
  return scrubbed.slice(0, 160) || "unknown error";
}

export function issueSignature(kind: SentinelIssueKind, tool: string, normalizedTitle: string): string {
  const digest = createHash("sha256").update(`${tool}\0${normalizedTitle}`).digest("hex").slice(0, 16);
  return `${kind}:${digest}`;
}

function isInsideOrSame(parentDir: string, candidateDir: string): boolean {
  const rel = relative(resolve(parentDir), resolve(candidateDir));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function hasGitAncestor(targetDir: string): boolean {
  let current = resolve(targetDir);
  while (true) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

export function assertSafeSentinelOutDir(dataDir: string, outDir: string): string {
  const resolvedOut = resolve(outDir);
  if (isInsideOrSame(dataDir, resolvedOut)) {
    throw new Error("Sentinel output directory must be outside the Spark data directory.");
  }
  if (hasGitAncestor(resolvedOut)) {
    throw new Error("Sentinel output directory cannot live inside a git repository.");
  }
  return resolvedOut;
}

function tableColumns(db: DatabaseSync, tableName: string): Set<string> {
  const rows = databaseRows(db.prepare(`PRAGMA table_info(${tableName})`).all());
  const cols = new Set<string>();
  for (const row of rows) {
    const name = optionalStringColumn(row, "name");
    if (name) cols.add(name);
  }
  return cols;
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
    .get(tableName);
  return Boolean(row);
}

function loadState(statePath: string): SentinelStateFile {
  if (!existsSync(statePath)) {
    return { version: 1, seenOccurrences: [], lastScanAt: 0 };
  }
  try {
    const parsed = JSON.parse(readFileSync(statePath, "utf8")) as Partial<SentinelStateFile>;
    if (parsed.version === 1 && Array.isArray(parsed.seenOccurrences)) {
      return {
        version: 1,
        seenOccurrences: parsed.seenOccurrences.filter((x): x is string => typeof x === "string"),
        lastScanAt: typeof parsed.lastScanAt === "number" ? parsed.lastScanAt : 0,
      };
    }
  } catch {
    // Reset malformed state cleanly without blocking scans.
  }
  return { version: 1, seenOccurrences: [], lastScanAt: 0 };
}

export function readSentinelIssues(outDir: string): SentinelIssue[] {
  const issuesPath = join(resolve(outDir), "issues.jsonl");
  if (!existsSync(issuesPath)) return [];
  const lines = readFileSync(issuesPath, "utf8").split(/\r?\n/).filter(Boolean);
  const issues: SentinelIssue[] = [];
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as SentinelIssue;
      if (parsed && typeof parsed.sig === "string" && typeof parsed.kind === "string") {
        issues.push(parsed);
      }
    } catch {
      // Skip corrupt trailing line.
    }
  }
  return issues;
}

function parseTimestampMs(raw: string | null | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function runSentinelScan(options: SentinelScanOptions): SentinelScanResult {
  const safeOut = assertSafeSentinelOutDir(options.dataDir, options.outDir);
  mkdirSync(safeOut, { recursive: true, mode: 0o700 });

  const sparkDbPath = join(resolve(options.dataDir), "spark.db");
  const legacyDbPath = join(resolve(options.dataDir), "openbot.db");
  const dbPath = existsSync(sparkDbPath) ? sparkDbPath : legacyDbPath;
  const statePath = join(safeOut, "state.json");
  const issuesPath = join(safeOut, "issues.jsonl");

  const state = loadState(statePath);
  const seen = new Set(state.seenOccurrences);
  const existingIssues = new Map<string, SentinelIssue>();
  for (const issue of readSentinelIssues(safeOut)) {
    existingIssues.set(issue.sig, issue);
  }

  const now = Date.now();
  const queueWaitMs = Math.max(10, options.queueWaitSeconds ?? 300) * 1000;
  const costThresholdUsd = Math.max(0.01, options.costThresholdUsd ?? 5);
  let newOccurrences = 0;

  const recordObservation = (obs: {
    occurrence: string;
    kind: SentinelIssueKind;
    tool: string;
    title: string;
    origin: SentinelIssueOrigin;
    severity: SentinelSeverity;
    agentId?: string;
    threadId?: string;
    turnId?: string;
    at: number;
    evidenceRef: { source: string; id: string };
  }) => {
    if (seen.has(obs.occurrence)) return;
    seen.add(obs.occurrence);
    newOccurrences += 1;

    const sig = issueSignature(obs.kind, obs.tool, obs.title);
    const current = existingIssues.get(sig);
    if (current) {
      current.count += 1;
      current.lastAt = Math.max(current.lastAt, obs.at);
      current.firstAt = Math.min(current.firstAt, obs.at);
      current.evidenceRef = obs.evidenceRef;
    } else {
      existingIssues.set(sig, {
        sig,
        kind: obs.kind,
        title: obs.title,
        origin: obs.origin,
        severity: obs.severity,
        ...(obs.tool ? { tool: obs.tool } : {}),
        ...(obs.agentId ? { agentId: obs.agentId } : {}),
        ...(obs.threadId ? { threadId: obs.threadId } : {}),
        ...(obs.turnId ? { turnId: obs.turnId } : {}),
        firstAt: obs.at,
        lastAt: obs.at,
        count: 1,
        evidenceRef: obs.evidenceRef,
      });
    }
  };

  if (existsSync(dbPath)) {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      if (tableExists(db, "turn_action_audits")) {
        const auditRows = databaseRows(
          db
            .prepare(
              `SELECT id, agent_id, thread_id, turn_id, tool_name, target_summary, status, created_at
               FROM turn_action_audits
               WHERE status IN ('failed', 'error', 'blocked', 'denied')
               ORDER BY created_at DESC LIMIT 500`,
            )
            .all(),
        );

        const retryBuckets = new Map<string, number>();
        for (const row of auditRows) {
          const id = requiredStringColumn(row, "id");
          const tool = requiredStringColumn(row, "tool_name");
          const agentId = requiredStringColumn(row, "agent_id");
          const threadId = requiredStringColumn(row, "thread_id");
          const turnId = requiredStringColumn(row, "turn_id");
          const summary = optionalStringColumn(row, "target_summary") ?? "";
          const status = requiredStringColumn(row, "status");
          const at = parseTimestampMs(optionalStringColumn(row, "created_at"), now);
          const title = normalizeIssueText(`${status}: ${summary || tool}`);
          const origin: SentinelIssueOrigin = tool.startsWith("openbot.") ? "harness" : "external";

          recordObservation({
            occurrence: `audit:${id}`,
            kind: "tool_error",
            tool,
            title,
            origin,
            severity: origin === "harness" ? "high" : "medium",
            agentId,
            threadId,
            turnId,
            at,
            evidenceRef: { source: "turn_action_audits", id },
          });

          const retryKey = `${turnId}:${tool}:${title}`;
          const hits = (retryBuckets.get(retryKey) ?? 0) + 1;
          retryBuckets.set(retryKey, hits);
          if (hits === 3) {
            recordObservation({
              occurrence: `retry:${retryKey}`,
              kind: "retry_loop",
              tool,
              title: `retry loop (${hits}x): ${title}`.slice(0, 160),
              origin,
              severity: "high",
              agentId,
              threadId,
              turnId,
              at,
              evidenceRef: { source: "turn_action_audits", id },
            });
          }
        }
      }

      if (tableExists(db, "routing_failover_events")) {
        const failoverRows = databaseRows(
          db
            .prepare(
              `SELECT id, agent_id, from_provider, from_model, to_provider, to_model, reason, created_at
               FROM routing_failover_events ORDER BY created_at DESC LIMIT 200`,
            )
            .all(),
        );
        for (const row of failoverRows) {
          const id = requiredStringColumn(row, "id");
          const agentId = requiredStringColumn(row, "agent_id");
          const fromModel = requiredStringColumn(row, "from_model");
          const toModel = requiredStringColumn(row, "to_model");
          const reason = requiredStringColumn(row, "reason");
          const at = parseTimestampMs(optionalStringColumn(row, "created_at"), now);
          recordObservation({
            occurrence: `failover:${id}`,
            kind: "routing_failover",
            tool: "model_router",
            title: normalizeIssueText(`${fromModel} -> ${toModel}: ${reason}`),
            origin: "external",
            severity: "medium",
            agentId,
            at,
            evidenceRef: { source: "routing_failover_events", id },
          });
        }
      }

      if (tableExists(db, "agent_usage")) {
        const usageRows = databaseRows(
          db
            .prepare(
              `SELECT id, agent_id, thread_id, turn_id, cost_usd, created_at
               FROM agent_usage WHERE cost_usd > ? ORDER BY created_at DESC LIMIT 100`,
            )
            .all(costThresholdUsd),
        );
        for (const row of usageRows) {
          const id = requiredStringColumn(row, "id");
          const costUsd = optionalNumberColumn(row, "cost_usd") ?? 0;
          const at = parseTimestampMs(optionalStringColumn(row, "created_at"), now);
          recordObservation({
            occurrence: `cost:${id}`,
            kind: "cost",
            tool: "usage_ledger",
            title: `single turn exceeded cost threshold ($${costUsd.toFixed(2)})`,
            origin: "harness",
            severity: "medium",
            agentId: optionalStringColumn(row, "agent_id") ?? undefined,
            threadId: optionalStringColumn(row, "thread_id") ?? undefined,
            turnId: optionalStringColumn(row, "turn_id") ?? undefined,
            at,
            evidenceRef: { source: "agent_usage", id },
          });
        }
      }

      if (tableExists(db, "agent_waits")) {
        const cols = tableColumns(db, "agent_waits");
        const idCol = cols.has("id") ? "id" : cols.has("wait_id") ? "wait_id" : null;
        if (idCol && cols.has("status") && cols.has("created_at")) {
          const waitRows = databaseRows(
            db
              .prepare(
                `SELECT ${idCol} AS id, ${cols.has("agent_id") ? "agent_id" : "NULL AS agent_id"}, ${cols.has("thread_id") ? "thread_id" : "NULL AS thread_id"}, status, created_at
                 FROM agent_waits WHERE status = 'waiting' ORDER BY created_at ASC LIMIT 100`,
              )
              .all(),
          );
          for (const row of waitRows) {
            const id = requiredStringColumn(row, "id");
            const createdMs = parseTimestampMs(optionalStringColumn(row, "created_at"), now);
            if (now - createdMs >= queueWaitMs) {
              recordObservation({
                occurrence: `wait:${id}`,
                kind: "queue_wait",
                tool: "agent_waits",
                title: "agent wait exceeded queue-wait threshold",
                origin: "harness",
                severity: "medium",
                agentId: optionalStringColumn(row, "agent_id") ?? undefined,
                threadId: optionalStringColumn(row, "thread_id") ?? undefined,
                at: now,
                evidenceRef: { source: "agent_waits", id },
              });
            }
          }
        }
      }
    } finally {
      db.close();
    }
  }

  const issues = [...existingIssues.values()].sort((a, b) => b.lastAt - a.lastAt);
  const serializedIssues = issues.map((issue) => JSON.stringify(issue)).join("\n");
  writeFileSync(issuesPath, serializedIssues ? `${serializedIssues}\n` : "", { mode: 0o600 });

  const trimmedSeen = [...seen].slice(-MAX_SEEN_OCCURRENCES);
  writeFileSync(
    statePath,
    JSON.stringify({ version: 1, seenOccurrences: trimmedSeen, lastScanAt: now } satisfies SentinelStateFile, null, 2),
    { mode: 0o600 },
  );

  return {
    scannedAt: now,
    outDir: safeOut,
    newOccurrences,
    totalIssues: issues.length,
    issues,
  };
}
