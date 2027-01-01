import type {
  ProjectActionEvaluation,
  ProjectCommandRisk,
  ProjectGuardrailPreset,
  ProjectPermissionRule,
  ProjectRuleEffect,
  ProjectRuleTargetKind,
  VoiceProjectIntent,
} from "@spark/contracts/ipc-projects";

const SECRET_FILE_PATTERNS: readonly RegExp[] = [
  /(^|[\\/])\.env($|\.|rc$)/i,
  /(^|[\\/])id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|keystore)$/i,
  /(^|[\\/])\.npmrc$/i,
  /(^|[\\/])\.git-credentials$/i,
  /(^|[\\/])\.netrc$/i,
  /(^|[\\/])\.kube[\\/]config$/i,
  /(^|[\\/])terraform\.tfstate(\.backup)?$/i,
  /(^|[\\/])credentials\.json$/i,
  /(^|[\\/])\.aws[\\/]credentials$/i,
  /(^|[\\/])secrets([\\/]|$)/i,
  /(^|[\\/])\.ssh([\\/]|$)/i,
];

export function isSecretSensitivePath(filePath: string): boolean {
  const trimmed = filePath.trim();
  if (!trimmed) return false;
  return SECRET_FILE_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function classifyCommandRisk(command: string): { risk: ProjectCommandRisk; reason: string } {
  const normalized = command.trim().toLowerCase();
  if (
    /\b(rm\s+-rf|rmdir\s+\/s|del\s+\/[sfq]|format\s+[a-z]:|diskpart|dd\s+if=|mkfs|git\s+push\s+.*--force|git\s+reset\s+--hard|drop\s+table|truncate\s+table|chmod\s+-r\s+777)\b/i.test(
      normalized,
    )
  ) {
    return { risk: "destructive", reason: "Potentially destructive or irreversible operation detected." };
  }
  if (
    /\b(curl|wget|invoke-webrequest|invoke-restmethod|ssh|scp|ftp|nc|netcat|git\s+push|git\s+fetch|git\s+pull|docker\s+push)\b/i.test(
      normalized,
    )
  ) {
    return { risk: "network", reason: "Accesses external network or remote repository." };
  }
  if (
    /\b(npm\s+install|npm\s+i\b|bun\s+add|bun\s+install|pnpm\s+add|yarn\s+add|pip\s+install|uv\s+add|cargo\s+install|winget|choco|brew\s+install|apt(-get)?\s+install)\b/i.test(
      normalized,
    )
  ) {
    return { risk: "install", reason: "Installs external packages or modifies system dependencies." };
  }
  if (
    /\b(mv|cp|rm|del|mkdir|rmdir|touch|set-content|add-content|out-file|remove-item|set-item|new-item|copy-item|move-item|clear-content|invoke-expression|iex|git\s+checkout|git\s+commit|git\s+merge|git\s+rebase|sed\s+-i|tee)\b/i.test(
      normalized,
    ) ||
    /\b(node|bun|deno)\s+(-e|--eval|-p|--print)\b|\bpython3?\s+-c\b|\b(perl|ruby)\s+-e\b|\b(powershell|pwsh)(\.exe)?\s+.*(-enc|-encodedcommand|-command|\s-c\b)|\bcmd(\.exe)?\s+\/c\b|\b(sh|bash|zsh)\s+-c\b/i.test(
      normalized,
    ) ||
    /(^|\s)>>?(\s|$)/.test(normalized)
  ) {
    return { risk: "file-write", reason: "Creates, modifies, moves, or deletes files in the workspace." };
  }
  return { risk: "read-only", reason: "Appears to inspect or read state without destructive side effects." };
}

function matchGlobLinear(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (t < text.length) {
    const ch = pattern[p];
    if (ch === "*") {
      starIdx = p;
      p += 1;
      matchIdx = t;
    } else if (ch === "?" || ch === text[t]) {
      p += 1;
      t += 1;
    } else if (starIdx !== -1) {
      p = starIdx + 1;
      matchIdx += 1;
      t = matchIdx;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

function matchesPattern(pattern: string, target: string): boolean {
  const normalizedPattern = pattern.replaceAll("\\", "/").toLowerCase();
  const normalizedTarget = target.replaceAll("\\", "/").toLowerCase();
  if (!normalizedPattern.includes("*") && !normalizedPattern.includes("?")) {
    return normalizedTarget.includes(normalizedPattern);
  }
  return matchGlobLinear(`*${normalizedPattern}*`, normalizedTarget);
}

const EFFECT_RANK: Record<ProjectRuleEffect, number> = {
  deny: 3,
  ask: 2,
  allow: 1,
};

export function evaluateProjectPolicy(params: {
  targetKind: ProjectRuleTargetKind;
  target: string;
  effectivePreset: ProjectGuardrailPreset;
  restrictedMode: boolean;
  rules: readonly ProjectPermissionRule[];
}): ProjectActionEvaluation {
  const { targetKind, target, effectivePreset, restrictedMode, rules } = params;

  // 1. Secret Firewall always wins first
  if (targetKind === "path" && isSecretSensitivePath(target)) {
    return {
      decision: "deny",
      risk: null,
      reason: "Blocked by Secret Firewall: sensitive credential/key/env path.",
      matchedRuleId: null,
      secretBlocked: true,
      effectivePreset,
      restrictedMode,
    };
  }

  // 2. Explicit rules with strict Deny > Ask > Allow priority
  let bestRule: ProjectPermissionRule | null = null;
  for (const rule of rules) {
    if (rule.targetKind !== targetKind) continue;
    if (!matchesPattern(rule.pattern, target)) continue;
    if (!bestRule || EFFECT_RANK[rule.effect] > EFFECT_RANK[bestRule.effect]) {
      bestRule = rule;
    }
  }

  const classification = targetKind === "command" ? classifyCommandRisk(target) : null;

  if (bestRule) {
    return {
      decision: bestRule.effect,
      risk: classification?.risk ?? null,
      reason: `Matched project rule (${bestRule.effect.toUpperCase()}): "${bestRule.pattern}"`,
      matchedRuleId: bestRule.id,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  // 3. Restricted Mode gate for untrusted executable workspace configs
  if (restrictedMode && (targetKind === "command" || targetKind === "mcp")) {
    return {
      decision: "ask",
      risk: classification?.risk ?? null,
      reason: "Restricted Mode: project contains untrusted executable configs. Trust the folder to run freely.",
      matchedRuleId: null,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  // 4. Preset baseline (Request Review / Auto / Turbo)
  if (effectivePreset === "read-only") {
    if (targetKind === "command" && classification?.risk === "read-only") {
      return {
        decision: "allow",
        risk: "read-only",
        reason: "Read-Only preset allows non-modifying inspection.",
        matchedRuleId: null,
        secretBlocked: false,
        effectivePreset,
        restrictedMode,
      };
    }
    return {
      decision: "deny",
      risk: classification?.risk ?? null,
      reason: "Blocked by Read-Only preset.",
      matchedRuleId: null,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  if (effectivePreset === "full-power") {
    return {
      decision: "allow",
      risk: classification?.risk ?? null,
      reason: "Turbo preset allows operations without restrictions.",
      matchedRuleId: null,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  if (effectivePreset === "workspace-safe") {
    if (targetKind === "command") {
      const risk = classification?.risk ?? "read-only";
      return {
        decision: risk === "read-only" ? "allow" : "ask",
        risk,
        reason:
          risk === "read-only"
            ? "Request Review allows read-only commands in sandbox."
            : `Request Review pauses: ${classification?.reason ?? "sensitive operation."}`,
        matchedRuleId: null,
        secretBlocked: false,
        effectivePreset,
        restrictedMode,
      };
    }
    return {
      decision: "ask",
      risk: null,
      reason: "Request Review asks before sensitive operations.",
      matchedRuleId: null,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  // Auto ("inherit") mode
  if (targetKind === "command") {
    const risk = classification?.risk ?? "read-only";
    const decision: ProjectRuleEffect =
      risk === "destructive" ? "deny" : risk === "network" || risk === "install" ? "ask" : "allow";
    return {
      decision,
      risk,
      reason: `Auto (${risk}): ${classification?.reason ?? "Evaluated automatically."}`,
      matchedRuleId: null,
      secretBlocked: false,
      effectivePreset,
      restrictedMode,
    };
  }

  return {
    decision: "allow",
    risk: null,
    reason: "Auto mode allowed this non-destructive operation.",
    matchedRuleId: null,
    secretBlocked: false,
    effectivePreset,
    restrictedMode,
  };
}

export function detectDecisionConflicts(
  candidateTitle: string,
  candidateDecision: string,
  existing: ReadonlyArray<{ title: string; decision: string; status: string }>,
): string[] {
  const stop = new Set(["the", "and", "for", "with", "that", "this", "use", "from", "into", "not", "are", "was"]);
  const tokenize = (text: string) =>
    new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !stop.has(w)),
    );
  const candidateTokens = tokenize(`${candidateTitle} ${candidateDecision}`);
  const negationMismatch = (a: string, b: string) => {
    const neg = /\b(never|avoid|dont|don't|no|disable|remove|drop|replace)\b/i;
    return neg.test(a) !== neg.test(b);
  };
  const warnings: string[] = [];
  for (const prev of existing) {
    if (prev.status !== "active") continue;
    const prevTokens = tokenize(`${prev.title} ${prev.decision}`);
    let overlap = 0;
    for (const token of candidateTokens) {
      if (prevTokens.has(token)) overlap += 1;
    }
    if (overlap >= 2 && negationMismatch(candidateDecision, prev.decision)) {
      warnings.push(`May conflict with active decision "${prev.title}"`);
    }
  }
  return warnings;
}

export function parseVoiceProjectIntent(rawText: string): VoiceProjectIntent {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  let preset: ProjectGuardrailPreset | null = null;
  if (lower.includes("request review") || lower.includes("safe") || lower.includes("sandbox")) {
    preset = "workspace-safe";
  } else if (lower.includes("turbo") || lower.includes("full power") || lower.includes("unrestricted")) {
    preset = "full-power";
  } else if (lower.includes("read only") || lower.includes("read-only")) {
    preset = "read-only";
  } else if (lower.includes("auto")) {
    preset = "inherit";
  }

  const pathMatch = text.match(/([A-Za-z]:\\[^\s"']+|\/[^\s"']+|~\/[^\s"']+|Downloads\/[^\s"']+|Documents\/[^\s"']+)/);
  const folderHint = pathMatch?.[1] ?? null;
  const nameHint = folderHint ? folderHint.split(/[\\/]+/).filter(Boolean).at(-1) ?? null : null;

  if (lower.includes("x-ray") || lower.includes("xray") || lower.includes("explain") && lower.includes("architecture")) {
    return { action: "run-xray", folderHint, preset, nameHint, summary: "Run Project X-Ray codebase analysis." };
  }
  if (lower.includes("verify") || lower.includes("run tests") || lower.includes("typecheck")) {
    return { action: "run-verify", folderHint, preset, nameHint, summary: "Run Self-Verification pipeline." };
  }
  if (lower.includes("worktree") || lower.includes("isolated branch")) {
    return { action: "create-worktree", folderHint, preset, nameHint, summary: "Create an isolated Git worktree." };
  }
  if (folderHint || lower.includes("open ") && lower.includes("project")) {
    return {
      action: "open-project",
      folderHint,
      preset,
      nameHint,
      summary: folderHint
        ? `Open "${folderHint}" as a project${preset ? ` in ${preset} mode` : ""}.`
        : "Create/open a project.",
    };
  }
  if (preset && (lower.includes("permission") || lower.includes("mode") || lower.includes("switch"))) {
    return {
      action: "set-permission",
      folderHint: null,
      preset,
      nameHint: null,
      summary: `Switch project permission mode to ${preset}.`,
    };
  }
  return { action: "unknown", folderHint: null, preset: null, nameHint: null, summary: "No structured project command matched." };
}
