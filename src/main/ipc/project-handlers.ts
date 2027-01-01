import {
  decodeBossBotApproval,
  decodeBossBotConfig,
  decodeBossBotDashboardSnapshot,
  decodeSendBossBotMessageResult,
  parseAddBossBotMemoryInput,
  parseAnalyzeBossBotMessagesInput,
  parseAssignBossBotTaskInput,
  parseBossBotProjectInput,
  parseCancelBossBotTaskInput,
  parseCreateBossBotTaskInput,
  parseCreateRealProjectAgentInput,
  parseCreateRealProjectChannelInput,
  parseCreateSpecialistBotInput,
  parseDelegateToRealAgentInput,
  parseEnrollBossBotMemberInput,
  parseEvaluateBossBotActionInput,
  parseExportBossBotLessonInput,
  parseListBossBotLessonsInput,
  parsePlanBossBotObjectiveInput,
  parseResolveBossBotApprovalInput,
  parseSendBossBotMessageInput,
  parseSetBossBotMemberEnabledInput,
  parseTransitionBossBotTaskInput,
  parseUpdateBossBotConfigInput,
  parseVerifyBossBotTaskInput,
} from "@spark/contracts/ipc-boss-bot";
import {
  decodeOptionalProjectSummary,
  decodeProjectDecisionList,
  decodeProjectSummary,
  decodeProjectSummaryList,
  decodeProjectTask,
  decodeProjectTaskList,
  parseAddProjectReviewCommentInput,
  parseAddProjectRuleInput,
  parseAppendProjectEventInput,
  parseBindProjectThreadInput,
  parseCreateProjectDecisionInput,
  parseCreateProjectInput,
  parseCreateProjectTaskInput,
  parseCreateProjectWorktreeInput,
  parseDeleteProjectRuleInput,
  parseDeleteProjectTaskInput,
  parseEvaluateProjectActionInput,
  parseGrantTemporaryTurboInput,
  parseImportProjectBlueprintInput,
  parseInspectProjectFolderInput,
  parseProjectFolderMutationInput,
  parseProjectIdInput,
  parseProjectWorktreeDiffInput,
  parseRemoveProjectWorktreeInput,
  parseRunProjectVerificationInput,
  parseSaveProjectContextStateInput,
  parseSetProjectFolderAccessInput,
  parseUpdateProjectInput,
  parseUpdateProjectReviewCommentInput,
  parseUpdateProjectTaskInput,
  parseVoiceProjectIntentInput,
} from "@spark/contracts/ipc-projects";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import type { Effect } from "effect";
import { randomUUID } from "node:crypto";
import type { BrowserWindow } from "electron";
import type { AgentService } from "../../backend/agent-service";
import type { HostService } from "../host-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import { isCwdAllowedForProject, isRestrictedModeForCwd } from "../../backend/projects/boss-bot-verification";
import { inspectProjectFolder } from "../../backend/projects/project-folder-inspector";
import { evaluateProjectPolicy, parseVoiceProjectIntent } from "../../backend/projects/project-policy-engine";
import { detectVerificationCommands, runVerificationStep } from "../../backend/projects/project-verifier";
import {
  createProjectWorktree,
  getProjectWorktreeDiff,
  isRegisteredProjectWorktree,
  listProjectWorktrees,
  removeProjectWorktree,
} from "../../backend/projects/project-worktree-manager";
import { runProjectXRay } from "../../backend/projects/project-xray";
import { pickFolders } from "../folder-dialog";
import type { ResponseDecoder } from "../remote-host-decoding";
import type { RemoteRequestInit } from "../remote-server-client";
import type { RemoteWorkflowError } from "../remote-service-effects";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";
import { scopedHandler, scopedQueryHandler } from "./scoped-handler";

export interface ProjectsRemoteServers {
  supportsCapability(serverId: string, capability: typeof PROJECTS_TEAM_CAPABILITY): boolean;
  request<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    init?: RemoteRequestInit,
  ): Effect.Effect<T, RemoteWorkflowError>;
}

const acceptEmpty: ResponseDecoder<void> = () => undefined;

export interface ProjectIpcDependencies {
  service: Pick<
    AgentService,
    "projects" | "projectIntelligence" | "bossBot" | "listAgents" | "createAgent" | "sendMessage" | "channels"
  >;
  host?: Pick<HostService, "channelActor" | "conversationSender">;
  remoteServers?: ProjectsRemoteServers;
  getMainWindow: () => BrowserWindow | null;
}

export function projectIpcHandlers({
  service,
  host,
  remoteServers,
  getMainWindow,
}: ProjectIpcDependencies): Pick<IpcGroupHandlers, "projects" | "bossBot"> {
  const intel = service.projectIntelligence;
  const bossBot = service.bossBot;

  function remoteRequest<T>(
    serverId: string,
    path: string,
    decoder: ResponseDecoder<T>,
    body: unknown,
  ): Promise<T> {
    if (!remoteServers || !remoteServers.supportsCapability(serverId, PROJECTS_TEAM_CAPABILITY)) {
      throw new Error("Projects are not supported by this host.");
    }
    return runCauseEffect(
      remoteServers.request(serverId, path, decoder, {
        method: "POST",
        body,
      }),
    );
  }

  // Wire live SPARK agent/channel/delegation bridge so Boss Bot executes real actions
  bossBot.setRuntimeBridge({
    listRealAgents: () =>
      service.listAgents().map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description,
        provider: a.provider,
        model: a.model,
        avatarSeed: a.avatarSeed,
        avatarHue: a.avatarHue,
        avatarColor: a.avatarColor ?? null,
      })),
    createRealAgent: async (input) => {
      const seed = input.name.toLowerCase().replace(/[^a-z0-9]/g, "") || randomUUID().slice(0, 8);
      const created = await runCauseEffect(
        service.createAgent(
          {
            name: input.name,
            description: input.description,
            avatarSeed: seed,
            avatarHue: null,
            initialMessage: "",
            ...(input.provider ? { provider: input.provider as never } : {}),
            ...(input.model ? { model: input.model as never } : {}),
          },
          undefined,
          undefined,
          host?.conversationSender(),
          true,
        ),
      );
      return {
        id: created.id,
        name: created.name,
        description: created.description,
        provider: created.provider,
        model: created.model,
        avatarSeed: created.avatarSeed,
        avatarHue: created.avatarHue,
        avatarColor: created.avatarColor ?? null,
      };
    },
    listRealChannels: () => {
      const actorId = host?.channelActor().id ?? "";
      if (!actorId) return [];
      return service.channels.store.list(actorId, true).map((c) => ({
        id: c.id,
        name: c.name,
        title: c.title,
        memberCount: c.members.length,
        archived: Boolean(c.archived),
      }));
    },
    createRealChannel: async (input) => {
      if (!host) throw new Error("Host service unavailable.");
      const channelId = `chan-${randomUUID().slice(0, 8)}`;
      const members = (input.memberAgentIds ?? []).map((agentId) => ({ agentId }));
      await runCauseEffect(
        service.channels.command(
          {
            type: "save",
            operationId: `op-${randomUUID()}`,
            channelId,
            draft: {
              name: input.name,
              title: input.title || input.name,
              instructions: input.instructions || `Channel for project collaboration.`,
              members,
              leadAgentId: members[0]?.agentId ?? null,
            },
          },
          host.channelActor(),
        ),
      );
      return {
        id: channelId,
        name: input.name,
        title: input.title || input.name,
        memberCount: members.length,
        archived: false,
      };
    },
    delegateToRealAgent: async (input) => {
      const agent = service.listAgents().find((a) => a.id === input.agentId);
      if (!agent) throw new Error("Agent not found.");
      const receipt = await runCauseEffect(
        service.sendMessage(
          {
            agentId: agent.id,
            text: input.text,
            clientMessageId: `bb-${randomUUID()}`,
          },
          host?.conversationSender(),
        ),
      );
      service.projects.bindThread({
        projectId: input.projectId,
        threadId: `project:${input.projectId}:agent:${agent.id}`,
        agentId: agent.id,
        mode: service.projects.get(input.projectId)?.defaultMode ?? "local",
      });
      const accepted = receipt.deliveries.length > 0;
      return {
        agentId: agent.id,
        agentName: agent.name,
        accepted,
        message: accepted ? `Delivered to ${agent.name}.` : `No delivery confirmed for ${agent.name}.`,
      };
    },
  });

  return {
    projects: {
      list: scopedQueryHandler({
        local: () => service.projects.list(),
        remote: (serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.list, decodeProjectSummaryList, {}),
      }),
      get: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => service.projects.get(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.get, decodeOptionalProjectSummary, input),
      }),
      create: scopedHandler(parseCreateProjectInput, {
        local: (input) => {
          const created = service.projects.create(input);
          intel.appendEvent({
            projectId: created.id,
            kind: "project.created",
            summary: `Created project "${created.name}" with ${created.folders.length} folder(s).`,
          });
          // Automatically pre-create 1 singleton Boss Bot per new project (idempotent)
          bossBot.ensureForProject(created.id);
          return created;
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.create, decodeProjectSummary, input),
      }),
      update: payloadHandler(parseUpdateProjectInput, (input) => {
        const updated = service.projects.update(input);
        intel.appendEvent({
          projectId: updated.id,
          kind: "project.updated",
          summary: `Updated project settings (${updated.guardrailPreset}, ${updated.defaultMode}, ${updated.lifecycleStage}).`,
        });
        return updated;
      }),
      archive: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => service.projects.archive(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.archive, decodeProjectSummary, input),
      }),
      delete: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => {
          service.projects.delete(projectId);
        },
        remote: (input, serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.delete, acceptEmpty, input),
      }),
      pickFolders: handler(async () => {
        const selected = await pickFolders(getMainWindow(), {
          title: "Open workspace",
          buttonLabel: "Select Folder",
          properties: ["openDirectory", "createDirectory", "multiSelections"],
        });
        if (selected.length === 0) {
          return { cancelled: true, inspections: [] };
        }
        const inspections = await Promise.all(selected.map((folderPath) => inspectProjectFolder(folderPath)));
        return { cancelled: false, inspections };
      }),
      inspectFolder: payloadHandler(parseInspectProjectFolderInput, ({ path }) => inspectProjectFolder(path)),
      addFolder: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) => {
        const updated = service.projects.addFolder(projectId, path);
        intel.appendEvent({ projectId, kind: "folder.added", summary: `Added folder: ${path}` });
        return updated;
      }),
      removeFolder: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) => {
        const updated = service.projects.removeFolder(projectId, path);
        intel.appendEvent({ projectId, kind: "folder.removed", summary: `Removed folder: ${path}` });
        return updated;
      }),
      setPrimaryFolder: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) =>
        service.projects.setPrimaryFolder(projectId, path),
      ),
      setFolderAccessMode: payloadHandler(parseSetProjectFolderAccessInput, ({ projectId, path, accessMode }) =>
        service.projects.setFolderAccessMode(projectId, path, accessMode),
      ),
      trustFolder: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) => {
        const updated = service.projects.trustFolder(projectId, path);
        intel.appendEvent({ projectId, kind: "folder.trusted", summary: `Trusted folder: ${path}` });
        return updated;
      }),
      addExclusion: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) =>
        service.projects.addExclusion(projectId, path),
      ),
      removeExclusion: payloadHandler(parseProjectFolderMutationInput, ({ projectId, path }) =>
        service.projects.removeExclusion(projectId, path),
      ),
      bindThread: payloadHandler(parseBindProjectThreadInput, (input) => {
        service.projects.bindThread(input);
        intel.appendEvent({
          projectId: input.projectId,
          threadId: input.threadId,
          agentId: input.agentId ?? null,
          kind: "thread.bound",
          summary: `Started conversation (${input.mode ?? "local"} mode).`,
        });
      }),

      // ── Permission Rules & Temporary Turbo ──────────────────────────────
      listRules: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.listRules(projectId)),
      addRule: payloadHandler(parseAddProjectRuleInput, (input) => intel.addRule(input)),
      deleteRule: payloadHandler(parseDeleteProjectRuleInput, ({ projectId, ruleId }) => {
        intel.deleteRule(projectId, ruleId);
      }),
      getTurboGrant: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.getTurboGrant(projectId)),
      grantTemporaryTurbo: payloadHandler(parseGrantTemporaryTurboInput, ({ projectId, durationMinutes }) =>
        intel.grantTemporaryTurbo(projectId, durationMinutes),
      ),
      revokeTurbo: payloadHandler(parseProjectIdInput, ({ projectId }) => {
        intel.revokeTurbo(projectId, false);
      }),
      evaluateAction: payloadHandler(parseEvaluateProjectActionInput, async ({ projectId, targetKind, target }) => {
        const project = service.projects.get(projectId);
        if (!project) throw new Error("Project not found.");
        const effectivePreset = intel.resolveEffectivePreset(projectId);
        const inspections = await Promise.all(project.folders.map((f) => inspectProjectFolder(f.path)));
        const restrictedMode = project.folders.some((folder, idx) => !folder.trusted && inspections[idx]?.needsTrust);
        const rules = intel.listRules(projectId);
        return evaluateProjectPolicy({ targetKind, target, effectivePreset, restrictedMode, rules });
      }),

      // ── Timeline, Replay, Tasks & Decisions ─────────────────────────────
      listEvents: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.listEvents(projectId)),
      appendEvent: payloadHandler(parseAppendProjectEventInput, (input) => intel.appendEvent(input)),
      listTasks: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listTasks(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listTasks, decodeProjectTaskList, input),
      }),
      createTask: scopedHandler(parseCreateProjectTaskInput, {
        local: (input) => intel.createTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.createTask, decodeProjectTask, input),
      }),
      updateTask: payloadHandler(parseUpdateProjectTaskInput, (input) => intel.updateTask(input)),
      deleteTask: payloadHandler(parseDeleteProjectTaskInput, ({ projectId, taskId }) => {
        intel.deleteTask(projectId, taskId);
      }),
      listDecisions: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listDecisions(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listDecisions, decodeProjectDecisionList, input),
      }),
      addDecision: payloadHandler(parseCreateProjectDecisionInput, (input) => intel.addDecision(input)),

      // ── Project X-Ray & Knowledge Graph ─────────────────────────────────
      runXRay: payloadHandler(parseProjectIdInput, async ({ projectId }) => {
        const project = service.projects.get(projectId);
        if (!project) throw new Error("Project not found.");
        const report = await runProjectXRay(
          projectId,
          project.folders.filter((f) => f.found).map((f) => f.path),
          project.exclusions,
        );
        intel.saveXRayReport(report);
        return report;
      }),
      getXRay: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.getLatestXRaySummary(projectId)),

      // ── Git Worktree Manager ────────────────────────────────────────────
      listWorktrees: payloadHandler(parseProjectIdInput, async ({ projectId }) => {
        const project = service.projects.get(projectId);
        if (!project?.primaryFolderPath) return [];
        return listProjectWorktrees(project.primaryFolderPath);
      }),
      createWorktree: payloadHandler(parseCreateProjectWorktreeInput, async ({ projectId, name, baseBranch }) => {
        const project = service.projects.get(projectId);
        if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
        const entry = await createProjectWorktree(project.primaryFolderPath, name, baseBranch);
        intel.appendEvent({
          projectId,
          kind: "worktree.created",
          summary: `Created Git worktree "${entry.branch ?? name}" at ${entry.path}.`,
        });
        return entry;
      }),
      diffWorktree: payloadHandler(parseProjectWorktreeDiffInput, async ({ projectId, worktreePath }) => {
        const project = service.projects.get(projectId);
        if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
        const allowed = await isRegisteredProjectWorktree(project.primaryFolderPath, worktreePath);
        if (!allowed) throw new Error("Worktree path does not belong to this project.");
        return getProjectWorktreeDiff(worktreePath);
      }),
      removeWorktree: payloadHandler(parseRemoveProjectWorktreeInput, async ({ projectId, worktreePath, force }) => {
        const project = service.projects.get(projectId);
        if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
        await removeProjectWorktree(project.primaryFolderPath, worktreePath, force);
        intel.appendEvent({
          projectId,
          kind: "worktree.removed",
          summary: `Removed Git worktree at ${worktreePath}.`,
        });
      }),

      // ── Self-Verification Pipeline ──────────────────────────────────────
      detectVerificationCommands: payloadHandler(parseProjectIdInput, async ({ projectId }) => {
        const project = service.projects.get(projectId);
        if (!project?.primaryFolderPath) return [];
        return detectVerificationCommands(project.primaryFolderPath);
      }),
      runVerification: payloadHandler(parseRunProjectVerificationInput, async ({ projectId, commands, cwd }) => {
        const project = service.projects.get(projectId);
        if (!project) throw new Error("Project not found.");
        const targetCwd = cwd ?? project.primaryFolderPath;
        if (!targetCwd) throw new Error("No working folder configured.");
        if (!(await isCwdAllowedForProject(project, targetCwd))) {
          throw new Error("Verification folder is outside this project's attached folders and worktrees.");
        }
        const effectivePreset = intel.resolveEffectivePreset(projectId);
        const restrictedMode = await isRestrictedModeForCwd(project, targetCwd);
        const rules = intel.listRules(projectId);
        for (const cmd of commands) {
          const decision = evaluateProjectPolicy({
            targetKind: "command",
            target: cmd,
            effectivePreset,
            restrictedMode,
            rules,
          });
          if (decision.decision === "deny" || restrictedMode) {
            throw new Error(`Verification command blocked: ${decision.reason}`);
          }
        }
        const started = Date.now();
        const results = [];
        for (const cmd of commands) {
          results.push(await runVerificationStep(targetCwd, cmd));
        }
        return intel.saveVerificationRun({
          projectId,
          cwd: targetCwd,
          commands,
          results,
          durationMs: Date.now() - started,
        });
      }),
      listVerificationRuns: payloadHandler(parseProjectIdInput, ({ projectId }) =>
        intel.listVerificationRuns(projectId),
      ),

      // ── Interactive Review Comments ─────────────────────────────────────
      listReviewComments: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.listReviewComments(projectId)),
      addReviewComment: payloadHandler(parseAddProjectReviewCommentInput, (input) => intel.addReviewComment(input)),
      updateReviewComment: payloadHandler(parseUpdateProjectReviewCommentInput, (input) =>
        intel.updateReviewComment(input),
      ),

      // ── Resume Exact Context ────────────────────────────────────────────
      getContextState: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.getContextState(projectId)),
      saveContextState: payloadHandler(parseSaveProjectContextStateInput, (input) => intel.saveContextState(input)),

      // ── Blueprint & Voice-to-Project ────────────────────────────────────
      exportBlueprint: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.exportBlueprint(projectId)),
      importBlueprint: payloadHandler(parseImportProjectBlueprintInput, ({ blueprint, folders }) => {
        const imported = intel.importBlueprint(blueprint, folders);
        bossBot.ensureForProject(imported.id);
        return imported;
      }),
      parseVoiceIntent: payloadHandler(parseVoiceProjectIntentInput, ({ text }) => parseVoiceProjectIntent(text)),
    },
    bossBot: {
      getDashboard: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.getDashboard(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.getBossBotDashboard, decodeBossBotDashboardSnapshot, input),
      }),
      updateConfig: scopedHandler(parseUpdateBossBotConfigInput, {
        local: (input) => bossBot.updateConfig(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.updateBossBotConfig, decodeBossBotConfig, input),
      }),
      evaluateAction: payloadHandler(parseEvaluateBossBotActionInput, (input) => bossBot.evaluateAction(input)),
      planObjective: payloadHandler(parsePlanBossBotObjectiveInput, (input) => bossBot.planObjective(input)),
      superviseTick: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.superviseTick(projectId)),
      listBots: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.listBots(projectId)),
      enrollBot: payloadHandler(parseEnrollBossBotMemberInput, (input) => bossBot.enrollBot(input)),
      createSpecialistBot: payloadHandler(parseCreateSpecialistBotInput, (input) =>
        bossBot.createSpecialistBot(input),
      ),
      setBotEnabled: payloadHandler(parseSetBossBotMemberEnabledInput, (input) => bossBot.setBotEnabled(input)),
      createTask: payloadHandler(parseCreateBossBotTaskInput, (input) => bossBot.createTask(input)),
      assignTask: payloadHandler(parseAssignBossBotTaskInput, (input) => bossBot.assignTask(input)),
      transitionTask: payloadHandler(parseTransitionBossBotTaskInput, (input) => bossBot.transitionTask(input)),
      cancelTask: payloadHandler(parseCancelBossBotTaskInput, (input) => bossBot.cancelTask(input)),
      verifyTask: payloadHandler(parseVerifyBossBotTaskInput, (input) => bossBot.verifyTask(input)),
      pauseTeam: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.pauseTeam(projectId)),
      resumeTeam: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.resumeTeam(projectId)),
      resolveApproval: scopedHandler(parseResolveBossBotApprovalInput, {
        local: (input) => bossBot.resolveApproval(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.resolveBossBotApproval, decodeBossBotApproval, input),
      }),
      analyzeMessages: payloadHandler(parseAnalyzeBossBotMessagesInput, (input) => bossBot.analyzeMessages(input)),
      refreshHealth: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.refreshHealth(projectId)),
      addMemory: payloadHandler(parseAddBossBotMemoryInput, (input) => bossBot.addMemory(input)),
      exportLesson: payloadHandler(parseExportBossBotLessonInput, (input) => bossBot.exportCrossProjectLesson(input)),
      listLessons: payloadHandler(parseListBossBotLessonsInput, ({ projectId }) =>
        bossBot.listCrossProjectLessons(projectId),
      ),
      sendMessage: scopedHandler(parseSendBossBotMessageInput, {
        local: (input) => bossBot.sendMessage(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.sendBossBotMessage, decodeSendBossBotMessageResult, input),
      }),
      clearChat: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => {
          bossBot.clearChat(projectId);
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.clearBossBotChat, acceptEmpty, input),
      }),
      createRealAgent: payloadHandler(parseCreateRealProjectAgentInput, (input) => bossBot.createRealAgent(input)),
      createRealChannel: payloadHandler(parseCreateRealProjectChannelInput, (input) =>
        bossBot.createRealChannel(input),
      ),
      delegateToAgent: payloadHandler(parseDelegateToRealAgentInput, (input) => bossBot.delegateToAgent(input)),
    },
  };
}
