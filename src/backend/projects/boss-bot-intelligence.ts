import type {
  BossBotCommInsightKind,
  BossBotHealthReport,
  BossBotHealthStatus,
  BossBotManagedBotType,
  BossBotMember,
  BossBotRecoveryAnalysis,
  BossBotTask,
} from "@spark/contracts/ipc-boss-bot";
import type {
  ProjectDecision,
  ProjectReviewComment,
  ProjectSummary,
  ProjectVerificationRun,
  ProjectXRayReport,
} from "@spark/contracts/ipc-projects";
import { redactText } from "@spark/logging";

export interface PlannedTaskDraft {
  title: string;
  description: string;
  acceptanceCriteria: string[];
  requiredBotType: BossBotManagedBotType;
  requiredCapabilities: string[];
  requiredTools: string[];
  dependsOnIndex: number[];
  parallelGroup: string | null;
  specialistName: string;
  specialistSpecialty: string;
  suggestSubagents: boolean;
}

const DOMAIN_BLUEPRINTS: Array<{
  keywords: RegExp;
  botType: BossBotManagedBotType;
  specialistName: string;
  specialistSpecialty: string;
  capabilities: string[];
  tools: string[];
  titlePrefix: string;
  criteria: string[];
  suggestSubagents: boolean;
}> = [
  {
    keywords: /\b(auth|login|security|oauth|jwt|permission|encrypt|vuln|audit|secret)\b/i,
    botType: "coding",
    specialistName: "Security Analyst",
    specialistSpecialty: "Security analysis, auth hardening, secret & permission auditing",
    capabilities: ["security", "auth", "audit", "permissions"],
    tools: ["read", "search", "command"],
    titlePrefix: "Security & Access Review",
    criteria: ["No secret files exposed", "Permissions enforce least privilege", "Auth edge cases covered"],
    suggestSubagents: false,
  },
  {
    keywords: /\b(db|database|schema|migration|sql|sqlite|postgres|model|table)\b/i,
    botType: "coding",
    specialistName: "Database Engineer",
    specialistSpecialty: "Database schemas, migrations, indexes, and persistence safety",
    capabilities: ["database", "sql", "migrations", "schema"],
    tools: ["read", "edit", "command"],
    titlePrefix: "Schema & Persistence Design",
    criteria: ["Idempotent migration applied cleanly", "Foreign keys & indexes verified", "Rollback safety checked"],
    suggestSubagents: false,
  },
  {
    keywords: /\b(api|backend|server|ipc|endpoint|route|service|auth|handler)\b/i,
    botType: "coding",
    specialistName: "Backend Developer",
    specialistSpecialty: "Backend services, API/IPC contracts, and runtime orchestration",
    capabilities: ["backend", "api", "typescript", "services"],
    tools: ["read", "edit", "command"],
    titlePrefix: "Backend Implementation",
    criteria: ["Contracts validated at boundaries", "No type errors", "Core flows implemented"],
    suggestSubagents: true,
  },
  {
    keywords: /\b(ui|frontend|react|solid|page|screen|dashboard|button|modal|css|design|theme)\b/i,
    botType: "coding",
    specialistName: "Frontend Engineer",
    specialistSpecialty: "UI components, state wiring, accessibility, and responsive styling",
    capabilities: ["frontend", "ui", "styling", "components"],
    tools: ["read", "edit", "search"],
    titlePrefix: "UI & Experience Implementation",
    criteria: ["Matches project theme & layout", "Loading/empty/error states handled", "Accessible controls"],
    suggestSubagents: false,
  },
  {
    keywords: /\b(research|investigate|compare|benchmark|docs|documentation|search)\b/i,
    botType: "research",
    specialistName: "Research Specialist",
    specialistSpecialty: "Codebase & documentation research and trade-off synthesis",
    capabilities: ["research", "analysis", "docs"],
    tools: ["read", "search", "web"],
    titlePrefix: "Technical Research",
    criteria: ["Findings cite verified sources", "Trade-offs documented clearly"],
    suggestSubagents: true,
  },
  {
    keywords: /\b(browser|web|scrape|navigate|e2e|playwright|click)\b/i,
    botType: "browser",
    specialistName: "Browser Operator",
    specialistSpecialty: "Web navigation, browser verification, and end-to-end flows",
    capabilities: ["browser", "web", "e2e"],
    tools: ["browser", "read"],
    titlePrefix: "Browser Flow Verification",
    criteria: ["Critical user flows load without errors", "Screenshots/observations attached"],
    suggestSubagents: false,
  },
  {
    keywords: /\b(desktop|computer|gui|window|os|click|screenshot)\b/i,
    botType: "computer-use",
    specialistName: "Computer Operator",
    specialistSpecialty: "Desktop automation and OS-level verification",
    capabilities: ["computer-use", "desktop"],
    tools: ["computer-use"],
    titlePrefix: "Desktop Workflow Check",
    criteria: ["Target desktop workflow completes safely"],
    suggestSubagents: false,
  },
  {
    keywords: /\b(file|folder|cleanup|organize|archive|rename|move|delete)\b/i,
    botType: "file-management",
    specialistName: "File Manager",
    specialistSpecialty: "Safe file organization, cleanup audits, and path verification",
    capabilities: ["file-management", "cleanup", "organization"],
    tools: ["read", "search"],
    titlePrefix: "File Organization & Audit",
    criteria: ["Changes stay strictly inside permitted folders", "Deletions require user approval"],
    suggestSubagents: false,
  },
];

/**
 * Intelligent Task Decomposition: breaks a high-level objective into a DAG of
 * small, verifiable tasks with dependency waves, acceptance criteria, and
 * matched specialist roles (always followed by independent testing & verification).
 */
export function decomposeObjective(params: {
  objective: string;
  xray: ProjectXRayReport | null;
  decisions: readonly ProjectDecision[];
  allowSubagents: boolean;
}): PlannedTaskDraft[] {
  const { objective, xray, decisions, allowSubagents } = params;
  const trimmed = objective.trim();
  const shortObj = trimmed.length > 72 ? `${trimmed.slice(0, 69)}...` : trimmed;
  const contextNote = [
    xray ? `X-Ray baseline: ${xray.fileCount} files, ${xray.apiRoutes.length} APIs, ${xray.schemaFiles.length} schemas.` : null,
    decisions.length > 0 ? `Active decisions: ${decisions.slice(0, 3).map((d) => d.title).join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  const drafts: PlannedTaskDraft[] = [];

  // Step 0: Analysis & planning task
  drafts.push({
    title: `Analyze scope & requirements: ${shortObj}`,
    description: `Inspect project structure, boundaries, and existing conventions for "${trimmed}". ${contextNote}`.trim(),
    acceptanceCriteria: [
      "Permitted folders and dependencies identified",
      "Existing decisions respected without conflicts",
      "Execution approach confirmed",
    ],
    requiredBotType: "research",
    requiredCapabilities: ["analysis"],
    requiredTools: ["read", "search"],
    dependsOnIndex: [],
    parallelGroup: null,
    specialistName: "Project Analyst",
    specialistSpecialty: "Requirement analysis, architecture mapping, and risk scoping",
    suggestSubagents: allowSubagents,
  });

  // Match specialized workstreams that can run in parallel after analysis
  const matched = DOMAIN_BLUEPRINTS.filter((bp) => bp.keywords.test(trimmed));
  const workstreams =
    matched.length > 0
      ? matched.slice(0, 4)
      : [
          {
            keywords: /.*/,
            botType: "coding" as const,
            specialistName: "Backend Developer",
            specialistSpecialty: "General feature implementation inside project scope",
            capabilities: ["implementation", "typescript"],
            tools: ["read", "edit", "command"],
            titlePrefix: "Core Implementation",
            criteria: ["Changes satisfy the objective", "No unrelated files modified", "Code compiles cleanly"],
            suggestSubagents: false,
          },
        ];

  const implIndices: number[] = [];
  for (const ws of workstreams) {
    implIndices.push(drafts.length);
    drafts.push({
      title: `${ws.titlePrefix}: ${shortObj}`,
      description: `Execute the ${ws.specialistName.toLowerCase()} portion of "${trimmed}". ${contextNote}`.trim(),
      acceptanceCriteria: ws.criteria,
      requiredBotType: ws.botType,
      requiredCapabilities: ws.capabilities,
      requiredTools: ws.tools,
      dependsOnIndex: [0],
      parallelGroup: workstreams.length > 1 ? "wave-impl" : null,
      specialistName: ws.specialistName,
      specialistSpecialty: ws.specialistSpecialty,
      suggestSubagents: allowSubagents && ws.suggestSubagents,
    });
  }

  // Final independent test & verification task
  drafts.push({
    title: `Test & verify: ${shortObj}`,
    description: `Independently verify implementation diffs, run project test/typecheck commands, and check acceptance criteria for "${trimmed}".`,
    acceptanceCriteria: [
      "All relevant verification commands pass",
      "Diffs match scoped task requirements",
      "No regressions or unverified claims",
    ],
    requiredBotType: "coding",
    requiredCapabilities: ["testing", "verification"],
    requiredTools: ["read", "command"],
    dependsOnIndex: implIndices,
    parallelGroup: null,
    specialistName: "Test Engineer",
    specialistSpecialty: "Test authoring, regression checks, and independent quality verification",
    suggestSubagents: false,
  });

  return drafts;
}

/** Finds an existing capable, enabled bot to reuse before creating duplicates. */
export function findReusableSpecialistBot(
  bots: readonly BossBotMember[],
  requiredBotType: BossBotManagedBotType,
  requiredCapabilities: readonly string[],
  specialty: string,
): BossBotMember | null {
  const reqCaps = requiredCapabilities.map((c) => c.toLowerCase());
  const specWords = specialty
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  let best: { bot: BossBotMember; score: number } | null = null;
  for (const bot of bots) {
    if (!bot.enabled) continue;
    if (bot.botType !== requiredBotType && bot.botType !== "general") continue;
    const bag = new Set([
      ...bot.capabilities.map((c) => c.toLowerCase()),
      ...bot.specialty
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3),
    ]);
    const capMatches = reqCaps.filter((c) => bag.has(c)).length;
    const specMatches = specWords.filter((w) => bag.has(w)).length;
    const allCapsMet = reqCaps.every((c) => bag.has(c));
    if (!allCapsMet && specMatches < 1) continue;
    const typeBonus = bot.botType === requiredBotType ? 5 : 1;
    const score = typeBonus + capMatches * 3 + specMatches;
    if (!best || score > best.score) best = { bot, score };
  }
  return best?.bot ?? null;
}

/**
 * Agent Communication Intelligence: reads channel/agent conversations to detect
 * conflicting recommendations, missing cross-agent info, repetition loops, and
 * actionable decision summaries.
 */
export function analyzeAgentCommunications(
  messages: ReadonlyArray<{ sender: string; text: string }>,
): Array<{
  kind: BossBotCommInsightKind;
  title: string;
  summary: string;
  involvedAgents: string[];
  recommendedAction: string;
}> {
  const insights: Array<{
    kind: BossBotCommInsightKind;
    title: string;
    summary: string;
    involvedAgents: string[];
    recommendedAction: string;
  }> = [];

  if (messages.length === 0) return insights;

  const stop = new Set(["the", "and", "for", "with", "that", "this", "should", "from", "into", "have", "will", "about"]);
  const wordsOf = (text: string) =>
    new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !stop.has(w)),
    );
  const negationPattern = /\b(never|avoid|don't|dont|not|disable|remove|drop|reject|instead of)\b/i;

  // 1. Detect conflicting recommendations between different agents
  const conflictPairs = new Set<string>();
  for (let i = 0; i < messages.length; i += 1) {
    for (let j = i + 1; j < messages.length; j += 1) {
      const a = messages[i];
      const b = messages[j];
      if (!a || !b || a.sender === b.sender) continue;
      const pairKey = [a.sender, b.sender].sort().join("::");
      if (conflictPairs.has(pairKey)) continue;
      const wa = wordsOf(a.text);
      const wb = wordsOf(b.text);
      let overlap = 0;
      for (const word of wa) if (wb.has(word)) overlap += 1;
      if (overlap >= 2 && negationPattern.test(a.text) !== negationPattern.test(b.text)) {
        conflictPairs.add(pairKey);
        insights.push({
          kind: "conflict",
          title: `Conflicting recommendations: ${a.sender} vs ${b.sender}`,
          summary: `${a.sender} and ${b.sender} appear to disagree on overlapping work ("${a.text.slice(0, 90)}" vs "${b.text.slice(0, 90)}").`,
          involvedAgents: [a.sender, b.sender],
          recommendedAction: "Summarize both options, record a Project Decision, and align both agents.",
        });
      }
    }
  }

  // 2. Detect missing info / unanswered questions
  const questionMsgs = messages.filter((m) => m.text.includes("?") || /\b(need|waiting on|blocked by|missing)\b/i.test(m.text));
  const latestQuestion = questionMsgs.at(-1);
  if (latestQuestion) {
    insights.push({
      kind: "missing_info",
      title: `Information dependency raised by ${latestQuestion.sender}`,
      summary: latestQuestion.text.slice(0, 220),
      involvedAgents: [...new Set(questionMsgs.map((m) => m.sender))],
      recommendedAction: "Route the question to the owning specialist bot or request user input.",
    });
  }

  // 3. Detect repetitive discussions (near-identical normalized messages)
  const seen = new Map<string, { count: number; senders: Set<string>; sample: string }>();
  for (const msg of messages) {
    const sig = [...wordsOf(msg.text)].sort().slice(0, 6).join("|");
    if (!sig) continue;
    const entry = seen.get(sig) ?? { count: 0, senders: new Set<string>(), sample: msg.text.slice(0, 120) };
    entry.count += 1;
    entry.senders.add(msg.sender);
    seen.set(sig, entry);
  }
  for (const entry of seen.values()) {
    if (entry.count >= 3) {
      insights.push({
        kind: "repetition",
        title: "Repetitive discussion loop detected",
        summary: `Similar point repeated ${entry.count} times: "${entry.sample}"`,
        involvedAgents: [...entry.senders],
        recommendedAction: "Pause discussion loop and convert into a concrete decision or task.",
      });
    }
  }

  // 4. Decision summary for multi-message threads
  const decisionMsgs = messages.filter((m) => /\b(decide|agreed|use |approve|let's go with|chosen)\b/i.test(m.text));
  const latestDecision = decisionMsgs.at(-1);
  if (latestDecision) {
    insights.push({
      kind: "decision_summary",
      title: "Actionable decision ready to record",
      summary: `${latestDecision.sender}: ${latestDecision.text.slice(0, 220)}`,
      involvedAgents: [...new Set(messages.map((m) => m.sender))],
      recommendedAction: "Save as a Project Decision so all bots follow the same direction.",
    });
  }

  return insights;
}

/**
 * Recovery Intelligence: investigates WHY a task failed instead of blindly retrying.
 */
export function diagnoseTaskFailure(params: {
  task: BossBotTask;
  error: string;
  maxAutoRetries: number;
  assignedBot: BossBotMember | null;
}): BossBotRecoveryAnalysis {
  const { task, error, maxAutoRetries, assignedBot } = params;
  const lower = error.toLowerCase();
  const evidence: string[] = [`Retry count: ${task.retryCount}/${maxAutoRetries}`];
  if (assignedBot) {
    evidence.push(`Assigned bot: ${assignedBot.name} (success=${assignedBot.successCount}, fail=${assignedBot.failureCount})`);
  }
  evidence.push(`Error snippet: ${error.slice(0, 180)}`);

  const now = new Date().toISOString();

  if (/\b(timeout|timed out|stalled|hung)\b/.test(lower)) {
    return {
      cause: "timeout",
      recommendedAction: task.acceptanceCriteria.length >= 3 ? "split" : "retry",
      summary:
        task.acceptanceCriteria.length >= 3
          ? "Task timed out and has multiple acceptance criteria; split into smaller subtasks."
          : "Task timed out; retry once with narrower scope or monitor closely.",
      evidence,
      analyzedAt: now,
    };
  }

  if (/\b(permission|denied|unauthorized|missing tool|not found|command not found|capability)\b/.test(lower)) {
    return {
      cause: "wrong_assignment",
      recommendedAction: "reassign",
      summary: "Assigned bot lacks required tool, permission, or capability; reassign to a better-matched bot.",
      evidence,
      analyzedAt: now,
    };
  }

  if (/\b(context|token|too large|overflow|exceeded)\b/.test(lower)) {
    return {
      cause: "task_too_large",
      recommendedAction: "split",
      summary: "Task exceeded execution/context bounds; decompose into smaller parallel subtasks.",
      evidence,
      analyzedAt: now,
    };
  }

  if (task.retryCount >= maxAutoRetries) {
    return {
      cause: "wrong_approach",
      recommendedAction: "escalate",
      summary: "Automatic retry limit reached; pause and request human review before changing approach.",
      evidence,
      analyzedAt: now,
    };
  }

  return {
    cause: "tool_error",
    recommendedAction: "change_approach",
    summary: "Failure appears operational or implementation-specific; adjust approach before retrying.",
    evidence,
    analyzedAt: now,
  };
}

/** Continuously assesses overall Project Health across 6 signals. */
export function assessProjectHealth(params: {
  project: ProjectSummary;
  xray: ProjectXRayReport | null;
  tasks: readonly BossBotTask[];
  verifyRuns: readonly ProjectVerificationRun[];
  reviewComments: readonly ProjectReviewComment[];
  untrustedExecutableFolders?: number;
}): BossBotHealthReport {
  const { project, xray, tasks, verifyRuns, reviewComments, untrustedExecutableFolders = 0 } = params;

  const missingFolders = project.folders.filter((f) => !f.found).length;
  const openComments = reviewComments.filter((c) => c.status === "open").length;
  const failedTasks = tasks.filter((t) => t.state === "failed").length;
  const completedTasks = tasks.filter((t) => t.state === "completed").length;
  const activeTasks = tasks.filter((t) => t.state !== "cancelled").length;

  const architectureHealth = Math.max(
    10,
    Math.min(100, 100 - missingFolders * 20 - (xray ? 0 : 10) - Math.min(20, openComments * 4)),
  );

  const recentRuns = verifyRuns.slice(0, 5);
  const passRatio =
    recentRuns.length === 0 ? 0.85 : recentRuns.filter((r) => r.status === "passed").length / recentRuns.length;
  const buildHealth = Math.round(passRatio * 100);
  const testHealth = Math.max(
    15,
    Math.min(100, Math.round(passRatio * 90 + (failedTasks === 0 ? 10 : -Math.min(25, failedTasks * 8)))),
  );

  const securityFindings = (xray?.blockedSecretFiles ?? 0) + untrustedExecutableFolders;
  const techDebtCount = openComments + failedTasks;
  const progressPercent = activeTasks === 0 ? 0 : Math.round((completedTasks / activeTasks) * 100);

  const overallScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        architectureHealth * 0.3 +
          buildHealth * 0.25 +
          testHealth * 0.25 +
          Math.max(0, 100 - techDebtCount * 8) * 0.1 +
          Math.max(0, 100 - securityFindings * 10) * 0.1,
      ),
    ),
  );

  const status: BossBotHealthStatus =
    overallScore >= 75 && failedTasks === 0 ? "healthy" : overallScore >= 50 ? "warning" : "critical";

  const summary = `Overall ${overallScore}/100 (${status}). ${completedTasks}/${activeTasks} tasks completed, ${recentRuns.length} recent verification run(s), ${openComments} open review note(s).`;

  return {
    projectId: project.id,
    architectureHealth,
    buildHealth,
    testHealth,
    securityFindings,
    techDebtCount,
    progressPercent,
    overallScore,
    status,
    summary,
    assessedAt: new Date().toISOString(),
  };
}

/** Strips absolute paths, env secrets, and bearer tokens before opt-in cross-project lesson storage. */
export function sanitizeLessonText(raw: string): string {
  return redactText(raw)
    .replace(/[A-Za-z]:\\(?:[^\s"'`,;]+\\)*[^\s"'`,;]+/g, "<path>")
    .replace(/(?:\/(?:Users|home|var|etc|tmp|opt|srv|mnt|root|Volumes))\/[^\s"'`,;]+/g, "<path>")
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{12,}|glpat-[A-Za-z0-9_-]{12,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|npm_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, "<redacted>")
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/[^:\s/]+:)[^@\s/]+@/gi, "$1<redacted>@")
    .replace(/\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*=\s*)[^\s,;]+/gi, "$1<redacted>")
    .trim();
}
