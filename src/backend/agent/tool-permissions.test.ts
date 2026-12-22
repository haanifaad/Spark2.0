import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ApprovalAutomationPreference,
  agentToolPermissionPolicy,
  agentToolPermissionTier,
  DEFAULT_APPROVAL_AUTOMATION_PREFERENCE,
  hasRestrictedToolPermissions,
  isAgentApproval,
  isApprovalAutomationPreference,
  parseUpdateAgentAdminSettingsInput,
  type ToolPermissionPolicy,
} from "@spark/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovalAutomation, readApprovalAutomation } from "../../main/approval-automation-store";
import { AttentionRegistry } from "./attention-registry";
import { pathsInsideWorkspace } from "./workspace-sandbox";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "spark-tool-perms-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("tool permission contracts", () => {
  it("resolves per-agent and per-tool tiers with legacy fallback", () => {
    const preference: ApprovalAutomationPreference = {
      defaultAutoApprove: true,
      autoApproveOverrides: { "agent-ask": false },
      toolPermissionOverrides: {
        "agent-custom": {
          shell: "always-ask",
          fileWriteOutsideWorkspace: "deny",
          network: "ask-once",
        },
      },
    };

    expect(isApprovalAutomationPreference(preference)).toBe(true);
    expect(agentToolPermissionPolicy(preference, "agent-default")).toEqual({
      shell: "auto",
      fileWriteOutsideWorkspace: "auto",
      network: "auto",
      browser: "auto",
    });
    expect(agentToolPermissionPolicy(preference, "agent-ask")).toEqual({
      shell: "always-ask",
      fileWriteOutsideWorkspace: "always-ask",
      network: "always-ask",
      browser: "always-ask",
    });
    expect(agentToolPermissionPolicy(preference, "agent-custom")).toEqual({
      shell: "always-ask",
      fileWriteOutsideWorkspace: "deny",
      network: "ask-once",
      browser: "auto",
    });
    expect(agentToolPermissionTier(preference, "agent-custom", "fileWriteOutsideWorkspace")).toBe("deny");
    expect(hasRestrictedToolPermissions(agentToolPermissionPolicy(preference, "agent-default"))).toBe(false);
    expect(hasRestrictedToolPermissions(agentToolPermissionPolicy(preference, "agent-custom"))).toBe(true);
  });

  it("validates AgentApproval with toolCategory and UpdateAgentAdminSettingsInput with toolPermissions", () => {
    expect(
      isAgentApproval({
        requestId: "req-1",
        agentId: "agent-1",
        threadId: "thread-1",
        turnId: "turn-1",
        kind: "command",
        command: "ls -la",
        cwd: "/tmp",
        reason: null,
        grantRoot: null,
        permissions: null,
        toolCategory: "shell",
      }),
    ).toBe(true);

    expect(
      isAgentApproval({
        requestId: "req-1",
        agentId: "agent-1",
        threadId: "thread-1",
        turnId: "turn-1",
        kind: "command",
        command: "ls",
        cwd: null,
        reason: null,
        grantRoot: null,
        permissions: null,
        toolCategory: "invalid-category",
      }),
    ).toBe(false);

    const parsed = parseUpdateAgentAdminSettingsInput({
      agentId: "agent-1",
      toolPermissions: { shell: "ask-once", browser: "deny" },
    });
    expect(parsed).toEqual({
      agentId: "agent-1",
      toolPermissions: { shell: "ask-once", browser: "deny" },
    });
  });
});

describe("ApprovalAutomation store persistence", () => {
  it("persists and reloads per-agent toolPermissionOverrides", async () => {
    const dir = makeTempDir();
    const path = join(dir, "approval-automation.json");
    const store = new ApprovalAutomation({
      path,
      initial: { ...DEFAULT_APPROVAL_AUTOMATION_PREFERENCE, autoApproveOverrides: {} },
      knownAgentIds: () => ["agent-1"],
    });

    await Effect.runPromise(
      store.set({
        agentId: "agent-1",
        toolPermissions: {
          shell: "ask-once",
          fileWriteOutsideWorkspace: "deny",
          network: "always-ask",
          browser: "auto",
        },
      }),
    );

    expect(store.toolTier("agent-1", "shell")).toBe("ask-once");
    expect(store.toolTier("agent-1", "fileWriteOutsideWorkspace")).toBe("deny");
    expect(store.toolTier("agent-1", "network")).toBe("always-ask");
    expect(store.toolTier("agent-1", "browser")).toBe("auto");

    const reloaded = await Effect.runPromise(readApprovalAutomation(path, ["agent-1"]));
    expect(reloaded.toolPermissionOverrides?.["agent-1"]).toEqual({
      shell: "ask-once",
      fileWriteOutsideWorkspace: "deny",
      network: "always-ask",
      browser: "auto",
    });
  });
});

describe("pathsInsideWorkspace", () => {
  it("distinguishes workspace writes from writes outside workspace regardless of access mode", () => {
    const dir = makeTempDir();
    const workspace = join(dir, "workspace");
    const shared = join(dir, "shared");
    const outside = join(dir, "outside");
    const agent = {
      id: "agent-1",
      access: "full" as const,
      additionalFolders: [],
      excludedFolders: [],
      workspacePath: workspace,
    };

    expect(pathsInsideWorkspace(agent, shared, [join(workspace, "file.txt")])).toBe(true);
    expect(pathsInsideWorkspace(agent, shared, [join(outside, "secret.txt")])).toBe(false);
    expect(pathsInsideWorkspace(agent, shared, [])).toBe(false);
  });
});

describe("AttentionRegistry fine-grained permission tiers", () => {
  function createRegistry(policy: ToolPermissionPolicy) {
    const dir = makeTempDir();
    const workspace = join(dir, "workspace");
    const shared = join(dir, "shared");
    const outside = join(dir, "outside");
    const events: unknown[] = [];

    const registry = new AttentionRegistry({
      conversation: {
        agentForThread: () => "agent-1",
        emitConversation: () => undefined,
        ensureSnapshot: () => ({}) as never,
        publicThreadId: (_agentId, threadId) => threadId,
      },
      browser: {} as never,
      hostedSites: {} as never,
      routines: {
        markNeedsAttention: () => undefined,
        markRunningForTurn: () => undefined,
        runsTurn: () => false,
      },
      approvalAutomation: {
        autoApproves: () => true,
        toolTier: (_agentId, category) => policy[category],
        toolPolicy: () => policy,
        set: () => Effect.succeed(DEFAULT_APPROVAL_AUTOMATION_PREFERENCE),
      },
      workspaceSandboxed: () => false,
      confinedWritesAllowed: () => false,
      pathsInsideWorkspace: (_agentId, paths) =>
        pathsInsideWorkspace(
          { id: "agent-1", access: "full", additionalFolders: [], excludedFolders: [], workspacePath: workspace },
          shared,
          paths,
        ),
      emit: (event) => events.push(event),
      emitError: () => undefined,
      emitRuntimeSnapshot: () => undefined,
    });

    return { registry, events, workspace, outside };
  }

  it("auto-denies shell commands when shell tier is deny", () => {
    const { registry, events } = createRegistry({
      shell: "deny",
      fileWriteOutsideWorkspace: "auto",
      network: "auto",
      browser: "auto",
    });
    const respond = vi.fn();
    const client = { provider: "codex", running: true, respond } as never;

    registry.surfaceApproval(
      client,
      {
        id: "req-shell-deny",
        method: "item/commandExecution/requestApproval",
        params: { threadId: "t1", turnId: "turn1", command: "rm -rf /tmp/x" },
      },
      "command",
    );

    expect(respond).toHaveBeenCalledWith("req-shell-deny", { decision: "decline" });
    expect(events).toHaveLength(0);
  });

  it("enforces ask-once for shell commands across repeated calls in the same thread", async () => {
    const { registry, events } = createRegistry({
      shell: "ask-once",
      fileWriteOutsideWorkspace: "auto",
      network: "auto",
      browser: "auto",
    });
    const respond = vi.fn();
    const client = { provider: "codex", running: true, respond } as never;

    registry.surfaceApproval(
      client,
      {
        id: "req-1",
        method: "item/commandExecution/requestApproval",
        params: { threadId: "t1", turnId: "turn1", command: "echo 1" },
      },
      "command",
    );

    expect(respond).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);

    await Effect.runPromise(registry.respondToApproval({ requestId: "req-1", decision: "accept" }));
    expect(respond).toHaveBeenCalledWith("req-1", { decision: "accept" });

    // Second shell command in the same thread should auto-approve without surfacing
    registry.surfaceApproval(
      client,
      {
        id: "req-2",
        method: "item/commandExecution/requestApproval",
        params: { threadId: "t1", turnId: "turn2", command: "echo 2" },
      },
      "command",
    );

    expect(respond).toHaveBeenCalledWith("req-2", { decision: "accept" });
    expect(events.filter((e) => (e as { type?: string }).type === "approval")).toHaveLength(1);
  });

  it("enforces fileWriteOutsideWorkspace only for writes outside the workspace", () => {
    const { registry, events, workspace, outside } = createRegistry({
      shell: "auto",
      fileWriteOutsideWorkspace: "always-ask",
      network: "auto",
      browser: "auto",
    });
    const respond = vi.fn();
    const client = { provider: "codex", running: true, respond } as never;

    // Inside workspace -> auto-approved
    registry.surfaceApproval(
      client,
      {
        id: "req-inside",
        method: "item/fileChange/requestApproval",
        params: { threadId: "t1", turnId: "turn1", grantRoot: join(workspace, "app.ts") },
      },
      "file-change",
    );
    expect(respond).toHaveBeenCalledWith("req-inside", { decision: "accept" });

    // Outside workspace -> held for approval
    registry.surfaceApproval(
      client,
      {
        id: "req-outside",
        method: "item/fileChange/requestApproval",
        params: { threadId: "t1", turnId: "turn1", grantRoot: join(outside, "etc.conf") },
      },
      "file-change",
    );
    expect(respond).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    expect((events[0] as { approval: { toolCategory?: string } }).approval.toolCategory).toBe(
      "fileWriteOutsideWorkspace",
    );
  });

  it("enforces browser and network tiers in awaitToolApproval", async () => {
    const { registry } = createRegistry({
      shell: "auto",
      fileWriteOutsideWorkspace: "auto",
      network: "deny",
      browser: "ask-once",
    });
    const client = { provider: "codex", running: true, respond: vi.fn() } as never;

    const netDecision = await Effect.runPromise(
      registry.awaitToolApproval(
        client,
        { id: "req-net", method: "item/tool/call", params: {} },
        {
          requestId: "req-net",
          agentId: "agent-1",
          threadId: "t1",
          turnId: "turn1",
          kind: "permissions",
          command: "openbot news",
          cwd: null,
          reason: "Network call",
          grantRoot: null,
          permissions: { fileSystem: { read: [], write: [] }, network: true },
          toolCategory: "network",
        },
        { toolCategory: "network" },
      ),
    );
    expect(netDecision).toBe("decline");

    // Browser ask-once: first call waits, second call auto-approves
    const browserPromise = Effect.runPromise(
      registry.awaitToolApproval(
        client,
        { id: "req-browser-1", method: "item/tool/call", params: {} },
        {
          requestId: "req-browser-1",
          agentId: "agent-1",
          threadId: "t1",
          turnId: "turn1",
          kind: "permissions",
          command: "open https://example.com",
          cwd: null,
          reason: "Browser action",
          grantRoot: null,
          permissions: null,
          toolCategory: "browser",
        },
        { toolCategory: "browser" },
      ),
    );
    await Effect.runPromise(registry.respondToApproval({ requestId: "req-browser-1", decision: "accept" }));
    expect(await browserPromise).toBe("accept");

    const secondBrowserDecision = await Effect.runPromise(
      registry.awaitToolApproval(
        client,
        { id: "req-browser-2", method: "item/tool/call", params: {} },
        {
          requestId: "req-browser-2",
          agentId: "agent-1",
          threadId: "t1",
          turnId: "turn2",
          kind: "permissions",
          command: "click #submit",
          cwd: null,
          reason: "Browser action",
          grantRoot: null,
          permissions: null,
          toolCategory: "browser",
        },
        { toolCategory: "browser" },
      ),
    );
    expect(secondBrowserDecision).toBe("accept");
  });
});
