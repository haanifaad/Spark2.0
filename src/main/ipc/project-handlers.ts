import {
  decodeBossBotActionEvaluation,
  decodeBossBotApproval,
  decodeBossBotCommunicationInsightList,
  decodeBossBotConfig,
  decodeBossBotCrossProjectLesson,
  decodeBossBotCrossProjectLessonList,
  decodeBossBotDashboardSnapshot,
  decodeBossBotHealthReport,
  decodeBossBotMember,
  decodeBossBotMemberList,
  decodeBossBotMemoryEntry,
  decodeBossBotRealAgentSummary,
  decodeBossBotRealChannelSummary,
  decodeBossBotSupervisionReport,
  decodeBossBotTask,
  decodeCreateSpecialistBotResult,
  decodeDelegateToRealAgentResult,
  decodePlanBossBotObjectiveResult,
  decodeSendBossBotMessageResult,
  decodeSetBossBotMemberEnabledResult,
  decodeVerifyBossBotTaskResult,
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
  decodeOptionalProjectTurboGrant,
  decodeOptionalProjectXRayReport,
  decodeProjectContextState,
  decodeProjectDecisionList,
  decodeProjectDecisionResult,
  decodeProjectEventList,
  decodeProjectPermissionRule,
  decodeProjectPermissionRuleList,
  decodeProjectReviewComment,
  decodeProjectReviewCommentList,
  decodeProjectSummary,
  decodeProjectSummaryList,
  decodeProjectTask,
  decodeProjectTaskList,
  decodeProjectTurboGrant,
  decodeProjectVerificationRun,
  decodeProjectVerificationRunList,
  decodeProjectWorktreeDiff,
  decodeProjectWorktreeEntry,
  decodeProjectWorktreeList,
  decodeProjectXRayReport,
  decodeStringListResult,
  parseAddProjectReviewCommentInput,
  parseAddProjectRuleInput,
  parseAppendProjectEventInput,
  parseAssignProjectAgentInput,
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
  parseRemoveProjectAgentInput,
  parseRemoveProjectWorktreeInput,
  parseRunProjectVerificationInput,
  parseSaveProjectContextStateInput,
  parseSetProjectFolderAccessInput,
  parseUpdateProjectInput,
  parseUpdateProjectReviewCommentInput,
  parseUpdateProjectTaskInput,
  parseVoiceProjectIntentInput,
} from "@spark/contracts/ipc-projects";
import {
  parseAddSessionMemoryInput,
  parseCreateProjectObjectiveInput,
  parseCreateProjectSessionInput,
  parseDeleteProjectInstructionInput,
  parseDeleteSessionMemoryInput,
  parseListSessionMemoriesInput,
  parseProjectFsListInput,
  parseProjectFsReadInput,
  parseProjectFsSearchInput,
  parseProjectFsWriteInput,
  parsePromoteSessionMemoryInput,
  parseSaveProjectInstructionInput,
  parseTransitionProjectObjectiveInput,
  parseUpdateProjectSessionInput,
  parseUpdateSessionMemoryInput,
} from "@spark/contracts/ipc-project-platform";
import { PROJECTS_TEAM_CAPABILITY, PROJECTS_TEAM_ROUTES } from "@spark/contracts/team-protocol/projects-v1";
import type { Effect } from "effect";
import { randomUUID } from "node:crypto";
import type { BrowserWindow } from "electron";
import type { AgentService } from "../../backend/agent-service";
import type { HostService } from "../host-service";
import { runCauseEffect } from "../../backend/effect-boundary";
import { extractJsonObject } from "../../backend/structured-output";
import { isCwdAllowedForProject, isRestrictedModeForCwd } from "../../backend/projects/boss-bot-verification";
import { discoverProjectContext } from "../../backend/projects/project-context-service";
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
  > &
    Partial<Pick<AgentService, "chooseWorkflowModel" | "generateWorkflowText" | "projectPlatform" | "projectFs">>;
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
  const requirePlatform = () => {
    if (!service.projectPlatform) throw new Error("Project platform store is unavailable.");
    return service.projectPlatform;
  };
  const requireFs = () => {
    if (!service.projectFs) throw new Error("Project filesystem service is unavailable.");
    return service.projectFs;
  };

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

  // Wire SPARK's existing AI provider infrastructure so Boss Bot reasons via real configured models
  const BOSS_BOT_LLM_TIMEOUT_MS = 45_000;
  function withLlmTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(BOSS_BOT_LLM_TIMEOUT_MS / 1000)}s.`));
      }, BOSS_BOT_LLM_TIMEOUT_MS);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  if (service.chooseWorkflowModel && service.generateWorkflowText) {
    const chooseModel = service.chooseWorkflowModel;
    const generateText = service.generateWorkflowText;
    bossBot.setLlmBridge({
      generateJson: async ({ prompt, preferredModel }) => {
        const chosen = await withLlmTimeout(
          runCauseEffect(
            chooseModel({
              provider: null,
              model: preferredModel ?? null,
              effort: null,
              light: !preferredModel,
            }),
          ),
          "AI model selection",
        );
        const raw = await withLlmTimeout(
          runCauseEffect(
            generateText({
              provider: chosen.provider,
              model: chosen.model,
              effort: chosen.effort,
              prompt,
              images: [],
            }),
          ),
          `AI provider (${chosen.provider}:${chosen.model})`,
        );
        let json: Record<string, unknown>;
        try {
          json = extractJsonObject(raw);
        } catch {
          throw new Error(
            `Model "${chosen.provider}:${chosen.model}" returned a non-JSON response (${raw.trim().slice(0, 140) || "empty output"}).`,
          );
        }
        return { provider: chosen.provider, model: chosen.model, json };
      },
    });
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
      if (input.projectId) {
        service.projects.assignAgent({
          projectId: input.projectId,
          agentId: created.id,
        });
      }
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
      const clientMessageId = input.idempotencyKey?.trim() || `bb-${randomUUID()}`;
      const receipt = await runCauseEffect(
        service.sendMessage(
          {
            agentId: agent.id,
            text: input.text,
            clientMessageId,
          },
          host?.conversationSender(),
        ),
      );
      service.projects.bindThread({
        projectId: input.projectId,
        threadId: input.sessionId ?? `project:${input.projectId}:agent:${agent.id}`,
        agentId: agent.id,
        mode: service.projects.get(input.projectId)?.defaultMode ?? "local",
      });
      const accepted = receipt.deliveries.length > 0;
      return {
        agentId: agent.id,
        agentName: agent.name,
        accepted,
        deliveryStatus: accepted ? "accepted" : "failed",
        message: accepted
          ? `Dispatched to ${agent.name} (awaiting agent result).`
          : `No delivery confirmed for ${agent.name}.`,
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
      update: scopedHandler(parseUpdateProjectInput, {
        local: (input) => {
          const updated = service.projects.update(input);
          intel.appendEvent({
            projectId: updated.id,
            kind: "project.updated",
            summary: `Updated project settings (${updated.guardrailPreset}, ${updated.defaultMode}, ${updated.lifecycleStage}).`,
          });
          return updated;
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.update, decodeProjectSummary, input),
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
      listAgentMemberships: scopedQueryHandler({
        local: () => service.projects.listAllAgentMemberships(),
        remote: () => [],
      }),
      assignAgent: scopedHandler(parseAssignProjectAgentInput, {
        local: (input) => {
          const agent = service.listAgents().find((item) => item.id === input.agentId);
          if (!agent) throw new Error("Agent not found.");
          const membership = service.projects.assignAgent(input);
          intel.appendEvent({
            projectId: input.projectId,
            agentId: input.agentId,
            kind: "agent.assigned",
            summary: `Assigned agent "${agent.name}" to project.`,
          });
          return membership;
        },
        remote: () => {
          throw new Error("Project agent assignment is currently local-host only.");
        },
      }),
      removeAgent: scopedHandler(parseRemoveProjectAgentInput, {
        local: ({ projectId, agentId }) => {
          const removed = service.projects.removeAgent(projectId, agentId);
          if (removed) {
            const agent = service.listAgents().find((item) => item.id === agentId);
            intel.appendEvent({
              projectId,
              agentId,
              kind: "agent.removed",
              summary: `Removed agent "${agent?.name ?? agentId}" from project (moved to Unassigned; history preserved).`,
            });
          }
        },
        remote: () => {
          throw new Error("Project agent removal is currently local-host only.");
        },
      }),

      // ── Permission Rules & Temporary Turbo ──────────────────────────────
      listRules: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listRules(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listRules, decodeProjectPermissionRuleList, input),
      }),
      addRule: scopedHandler(parseAddProjectRuleInput, {
        local: (input) => intel.addRule(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.addRule, decodeProjectPermissionRule, input),
      }),
      deleteRule: scopedHandler(parseDeleteProjectRuleInput, {
        local: ({ projectId, ruleId }) => {
          intel.deleteRule(projectId, ruleId);
        },
        remote: (input, serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.deleteRule, acceptEmpty, input),
      }),
      getTurboGrant: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.getTurboGrant(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.getTurboGrant, decodeOptionalProjectTurboGrant, input),
      }),
      grantTemporaryTurbo: scopedHandler(parseGrantTemporaryTurboInput, {
        local: ({ projectId, durationMinutes }) => intel.grantTemporaryTurbo(projectId, durationMinutes),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.grantTemporaryTurbo, decodeProjectTurboGrant, input),
      }),
      revokeTurbo: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => {
          intel.revokeTurbo(projectId, false);
        },
        remote: (input, serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.revokeTurbo, acceptEmpty, input),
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
      listEvents: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listEvents(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listEvents, decodeProjectEventList, input),
      }),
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
      updateTask: scopedHandler(parseUpdateProjectTaskInput, {
        local: (input) => intel.updateTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.updateTask, decodeProjectTask, input),
      }),
      deleteTask: scopedHandler(parseDeleteProjectTaskInput, {
        local: ({ projectId, taskId }) => {
          intel.deleteTask(projectId, taskId);
        },
        remote: (input, serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.deleteTask, acceptEmpty, input),
      }),
      listDecisions: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listDecisions(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listDecisions, decodeProjectDecisionList, input),
      }),
      addDecision: scopedHandler(parseCreateProjectDecisionInput, {
        local: (input) => intel.addDecision(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.addDecision, decodeProjectDecisionResult, input),
      }),

      // ── Project X-Ray & Knowledge Graph ─────────────────────────────────
      runXRay: scopedHandler(parseProjectIdInput, {
        local: async ({ projectId }) => {
          const project = service.projects.get(projectId);
          if (!project) throw new Error("Project not found.");
          const report = await runProjectXRay(
            projectId,
            project.folders.filter((f) => f.found).map((f) => f.path),
            project.exclusions,
          );
          intel.saveXRayReport(report);
          return report;
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.runXRay, decodeProjectXRayReport, input),
      }),
      getXRay: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.getLatestXRaySummary(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.getXRay, decodeOptionalProjectXRayReport, input),
      }),

      // ── Git Worktree Manager ────────────────────────────────────────────
      listWorktrees: scopedHandler(parseProjectIdInput, {
        local: async ({ projectId }) => {
          const project = service.projects.get(projectId);
          if (!project?.primaryFolderPath) return [];
          return listProjectWorktrees(project.primaryFolderPath);
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listWorktrees, decodeProjectWorktreeList, input),
      }),
      createWorktree: scopedHandler(parseCreateProjectWorktreeInput, {
        local: async ({ projectId, name, baseBranch }) => {
          const project = service.projects.get(projectId);
          if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
          const entry = await createProjectWorktree(project.primaryFolderPath, name, baseBranch);
          intel.appendEvent({
            projectId,
            kind: "worktree.created",
            summary: `Created Git worktree "${entry.branch ?? name}" at ${entry.path}.`,
          });
          return entry;
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.createWorktree, decodeProjectWorktreeEntry, input),
      }),
      diffWorktree: scopedHandler(parseProjectWorktreeDiffInput, {
        local: async ({ projectId, worktreePath }) => {
          const project = service.projects.get(projectId);
          if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
          const allowed = await isRegisteredProjectWorktree(project.primaryFolderPath, worktreePath);
          if (!allowed) throw new Error("Worktree path does not belong to this project.");
          return getProjectWorktreeDiff(worktreePath);
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.diffWorktree, decodeProjectWorktreeDiff, input),
      }),
      removeWorktree: scopedHandler(parseRemoveProjectWorktreeInput, {
        local: async ({ projectId, worktreePath, force }) => {
          const project = service.projects.get(projectId);
          if (!project?.primaryFolderPath) throw new Error("Project has no primary folder.");
          await removeProjectWorktree(project.primaryFolderPath, worktreePath, force);
          intel.appendEvent({
            projectId,
            kind: "worktree.removed",
            summary: `Removed Git worktree at ${worktreePath}.`,
          });
        },
        remote: (input, serverId) => remoteRequest(serverId, PROJECTS_TEAM_ROUTES.removeWorktree, acceptEmpty, input),
      }),

      // ── Self-Verification Pipeline ──────────────────────────────────────
      detectVerificationCommands: scopedHandler(parseProjectIdInput, {
        local: async ({ projectId }) => {
          const project = service.projects.get(projectId);
          if (!project?.primaryFolderPath) return [];
          return detectVerificationCommands(project.primaryFolderPath);
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.detectVerificationCommands, decodeStringListResult, input),
      }),
      runVerification: scopedHandler(parseRunProjectVerificationInput, {
        local: async ({ projectId, commands, cwd }) => {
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
        },
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.runVerification, decodeProjectVerificationRun, input),
      }),
      listVerificationRuns: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listVerificationRuns(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listVerificationRuns, decodeProjectVerificationRunList, input),
      }),

      // ── Interactive Review Comments ─────────────────────────────────────
      listReviewComments: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.listReviewComments(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listReviewComments, decodeProjectReviewCommentList, input),
      }),
      addReviewComment: scopedHandler(parseAddProjectReviewCommentInput, {
        local: (input) => intel.addReviewComment(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.addReviewComment, decodeProjectReviewComment, input),
      }),
      updateReviewComment: scopedHandler(parseUpdateProjectReviewCommentInput, {
        local: (input) => intel.updateReviewComment(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.updateReviewComment, decodeProjectReviewComment, input),
      }),

      // ── Resume Exact Context ────────────────────────────────────────────
      getContextState: scopedHandler(parseProjectIdInput, {
        local: ({ projectId }) => intel.getContextState(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.getContextState, decodeProjectContextState, input),
      }),
      saveContextState: scopedHandler(parseSaveProjectContextStateInput, {
        local: (input) => intel.saveContextState(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.saveContextState, decodeProjectContextState, input),
      }),

      // ── Blueprint & Voice-to-Project ────────────────────────────────────
      exportBlueprint: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.exportBlueprint(projectId)),
      importBlueprint: payloadHandler(parseImportProjectBlueprintInput, ({ blueprint, folders }) => {
        const imported = intel.importBlueprint(blueprint, folders);
        bossBot.ensureForProject(imported.id);
        return imported;
      }),
      parseVoiceIntent: payloadHandler(parseVoiceProjectIntentInput, ({ text }) => parseVoiceProjectIntent(text)),

      // ── Multi-Root Filesystem Service ───────────────────────────────────
      listDirectory: payloadHandler(parseProjectFsListInput, (input) => requireFs().listDirectory(input)),
      readFile: payloadHandler(parseProjectFsReadInput, (input) => requireFs().readFile(input)),
      writeFile: payloadHandler(parseProjectFsWriteInput, (input) => requireFs().writeFile(input)),
      searchFiles: payloadHandler(parseProjectFsSearchInput, (input) => requireFs().searchFiles(input)),

      // ── Multi-Root Context Discovery ────────────────────────────────────
      discoverContext: payloadHandler(parseProjectIdInput, async ({ projectId }) => {
        const project = service.projects.get(projectId);
        if (!project) throw new Error("Project not found.");
        intel.appendEvent({
          projectId,
          kind: "project.context.discovery.started",
          summary: `Started multi-root discovery across ${project.folders.length} root(s).`,
        });
        const indexes = await discoverProjectContext(project, requirePlatform());
        intel.appendEvent({
          projectId,
          kind: "project.context.discovery.completed",
          summary: `Indexed ${indexes.length} root(s) (${indexes.reduce((s, r) => s + r.fileCount, 0)} files).`,
        });
        return indexes;
      }),
      listRootIndexes: payloadHandler(parseProjectIdInput, ({ projectId }) =>
        requirePlatform().listRootIndexes(projectId),
      ),

      // ── Project & Root Instructions ─────────────────────────────────────
      listInstructions: payloadHandler(parseProjectIdInput, ({ projectId }) =>
        requirePlatform().listInstructions(projectId),
      ),
      saveInstruction: payloadHandler(parseSaveProjectInstructionInput, (input) =>
        requirePlatform().saveInstruction(input),
      ),
      deleteInstruction: payloadHandler(parseDeleteProjectInstructionInput, ({ projectId, instructionId }) => {
        requirePlatform().deleteInstruction(projectId, instructionId);
      }),

      // ── Independent Sessions & Isolated Memory ──────────────────────────
      listSessions: payloadHandler(parseProjectIdInput, ({ projectId }) => requirePlatform().listSessions(projectId)),
      createSession: payloadHandler(parseCreateProjectSessionInput, (input) =>
        requirePlatform().createSession(input),
      ),
      updateSession: payloadHandler(parseUpdateProjectSessionInput, (input) =>
        requirePlatform().updateSession(input),
      ),
      listSessionMemories: payloadHandler(parseListSessionMemoriesInput, ({ projectId, sessionId }) =>
        requirePlatform().listSessionMemories(projectId, sessionId),
      ),
      addSessionMemory: payloadHandler(parseAddSessionMemoryInput, (input) =>
        requirePlatform().addSessionMemory(input),
      ),
      updateSessionMemory: payloadHandler(parseUpdateSessionMemoryInput, (input) =>
        requirePlatform().updateSessionMemory(input),
      ),
      deleteSessionMemory: payloadHandler(parseDeleteSessionMemoryInput, ({ projectId, sessionId, memoryId }) => {
        requirePlatform().deleteSessionMemory(projectId, sessionId, memoryId);
      }),
      promoteSessionMemory: payloadHandler(parsePromoteSessionMemoryInput, ({ projectId, sessionId, memoryId, title }) =>
        requirePlatform().promoteMemoryToDecision(projectId, sessionId, memoryId, title),
      ),

      // ── Autonomous Objectives & Executions ──────────────────────────────
      listObjectives: payloadHandler(parseProjectIdInput, ({ projectId }) =>
        requirePlatform().listObjectives(projectId),
      ),
      createObjective: payloadHandler(parseCreateProjectObjectiveInput, (input) =>
        requirePlatform().createObjective(input),
      ),
      transitionObjective: payloadHandler(parseTransitionProjectObjectiveInput, ({ projectId, objectiveId, status }) =>
        requirePlatform().transitionObjective(projectId, objectiveId, status),
      ),
      listExecutions: payloadHandler(parseProjectIdInput, ({ projectId }) =>
        requirePlatform().listExecutions(projectId),
      ),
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
      evaluateAction: scopedHandler(parseEvaluateBossBotActionInput, {
        local: (input) => bossBot.evaluateAction(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.evaluateBossBotAction, decodeBossBotActionEvaluation, input),
      }),
      planObjective: scopedHandler(parsePlanBossBotObjectiveInput, {
        local: (input) => bossBot.planObjectiveWithLlm(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.planBossBotObjective, decodePlanBossBotObjectiveResult, input),
      }),
      superviseTick: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.superviseTick(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.superviseBossBot, decodeBossBotSupervisionReport, input),
      }),
      listBots: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.listBots(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listBossBotBots, decodeBossBotMemberList, input),
      }),
      enrollBot: scopedHandler(parseEnrollBossBotMemberInput, {
        local: (input) => bossBot.enrollBot(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.enrollBossBotBot, decodeBossBotMember, input),
      }),
      createSpecialistBot: scopedHandler(parseCreateSpecialistBotInput, {
        local: (input) => bossBot.createSpecialistBot(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.createBossBotSpecialistBot, decodeCreateSpecialistBotResult, input),
      }),
      setBotEnabled: scopedHandler(parseSetBossBotMemberEnabledInput, {
        local: (input) => bossBot.setBotEnabled(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.setBossBotBotEnabled, decodeSetBossBotMemberEnabledResult, input),
      }),
      createTask: scopedHandler(parseCreateBossBotTaskInput, {
        local: (input) => bossBot.createTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.createBossBotTask, decodeBossBotTask, input),
      }),
      assignTask: scopedHandler(parseAssignBossBotTaskInput, {
        local: (input) => bossBot.assignTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.assignBossBotTask, decodeBossBotTask, input),
      }),
      transitionTask: scopedHandler(parseTransitionBossBotTaskInput, {
        local: (input) => bossBot.transitionTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.transitionBossBotTask, decodeBossBotTask, input),
      }),
      cancelTask: scopedHandler(parseCancelBossBotTaskInput, {
        local: (input) => bossBot.cancelTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.cancelBossBotTask, decodeBossBotTask, input),
      }),
      verifyTask: scopedHandler(parseVerifyBossBotTaskInput, {
        local: (input) => bossBot.verifyTask(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.verifyBossBotTask, decodeVerifyBossBotTaskResult, input),
      }),
      pauseTeam: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.pauseTeam(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.pauseBossBotTeam, decodeBossBotConfig, input),
      }),
      resumeTeam: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.resumeTeam(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.resumeBossBotTeam, decodeBossBotConfig, input),
      }),
      resolveApproval: scopedHandler(parseResolveBossBotApprovalInput, {
        local: (input) => bossBot.resolveApprovalAndExecute(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.resolveBossBotApproval, decodeBossBotApproval, input),
      }),
      analyzeMessages: scopedHandler(parseAnalyzeBossBotMessagesInput, {
        local: (input) => bossBot.analyzeMessagesWithLlm(input),
        remote: (input, serverId) =>
          remoteRequest(
            serverId,
            PROJECTS_TEAM_ROUTES.analyzeBossBotMessages,
            decodeBossBotCommunicationInsightList,
            input,
          ),
      }),
      refreshHealth: scopedHandler(parseBossBotProjectInput, {
        local: ({ projectId }) => bossBot.refreshHealth(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.refreshBossBotHealth, decodeBossBotHealthReport, input),
      }),
      addMemory: scopedHandler(parseAddBossBotMemoryInput, {
        local: (input) => bossBot.addMemory(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.addBossBotMemory, decodeBossBotMemoryEntry, input),
      }),
      exportLesson: scopedHandler(parseExportBossBotLessonInput, {
        local: (input) => bossBot.exportCrossProjectLesson(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.exportBossBotLesson, decodeBossBotCrossProjectLesson, input),
      }),
      listLessons: scopedHandler(parseListBossBotLessonsInput, {
        local: ({ projectId }) => bossBot.listCrossProjectLessons(projectId),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.listBossBotLessons, decodeBossBotCrossProjectLessonList, input),
      }),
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
      createRealAgent: scopedHandler(parseCreateRealProjectAgentInput, {
        local: (input) => bossBot.createRealAgent(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.createBossBotRealAgent, decodeBossBotRealAgentSummary, input),
      }),
      createRealChannel: scopedHandler(parseCreateRealProjectChannelInput, {
        local: (input) => bossBot.createRealChannel(input),
        remote: (input, serverId) =>
          remoteRequest(
            serverId,
            PROJECTS_TEAM_ROUTES.createBossBotRealChannel,
            decodeBossBotRealChannelSummary,
            input,
          ),
      }),
      delegateToAgent: scopedHandler(parseDelegateToRealAgentInput, {
        local: (input) => bossBot.delegateToAgent(input),
        remote: (input, serverId) =>
          remoteRequest(serverId, PROJECTS_TEAM_ROUTES.delegateBossBotAgent, decodeDelegateToRealAgentResult, input),
      }),
    },
  };
}
