import {
  parseAddBossBotMemoryInput,
  parseAnalyzeBossBotMessagesInput,
  parseAssignBossBotTaskInput,
  parseBossBotProjectInput,
  parseCancelBossBotTaskInput,
  parseCreateBossBotTaskInput,
  parseCreateSpecialistBotInput,
  parseEnrollBossBotMemberInput,
  parseEvaluateBossBotActionInput,
  parseExportBossBotLessonInput,
  parseListBossBotLessonsInput,
  parsePlanBossBotObjectiveInput,
  parseResolveBossBotApprovalInput,
  parseSetBossBotMemberEnabledInput,
  parseTransitionBossBotTaskInput,
  parseUpdateBossBotConfigInput,
  parseVerifyBossBotTaskInput,
} from "@spark/contracts/ipc-boss-bot";
import {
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
import type { BrowserWindow } from "electron";
import type { AgentService } from "../../backend/agent-service";
import { inspectProjectFolder } from "../../backend/projects/project-folder-inspector";
import { evaluateProjectPolicy, parseVoiceProjectIntent } from "../../backend/projects/project-policy-engine";
import { detectVerificationCommands, runVerificationStep } from "../../backend/projects/project-verifier";
import {
  createProjectWorktree,
  getProjectWorktreeDiff,
  listProjectWorktrees,
  removeProjectWorktree,
} from "../../backend/projects/project-worktree-manager";
import { runProjectXRay } from "../../backend/projects/project-xray";
import { pickFolders } from "../folder-dialog";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

export interface ProjectIpcDependencies {
  service: Pick<AgentService, "projects" | "projectIntelligence" | "bossBot">;
  getMainWindow: () => BrowserWindow | null;
}

export function projectIpcHandlers({
  service,
  getMainWindow,
}: ProjectIpcDependencies): Pick<IpcGroupHandlers, "projects" | "bossBot"> {
  const intel = service.projectIntelligence;
  const bossBot = service.bossBot;

  return {
    projects: {
      list: handler(() => service.projects.list()),
      get: payloadHandler(parseProjectIdInput, ({ projectId }) => service.projects.get(projectId)),
      create: payloadHandler(parseCreateProjectInput, (input) => {
        const created = service.projects.create(input);
        intel.appendEvent({
          projectId: created.id,
          kind: "project.created",
          summary: `Created project "${created.name}" with ${created.folders.length} folder(s).`,
        });
        // Automatically pre-create 1 singleton Boss Bot per new project (idempotent)
        bossBot.ensureForProject(created.id);
        return created;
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
      archive: payloadHandler(parseProjectIdInput, ({ projectId }) => service.projects.archive(projectId)),
      delete: payloadHandler(parseProjectIdInput, ({ projectId }) => {
        service.projects.delete(projectId);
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
      listTasks: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.listTasks(projectId)),
      createTask: payloadHandler(parseCreateProjectTaskInput, (input) => intel.createTask(input)),
      updateTask: payloadHandler(parseUpdateProjectTaskInput, (input) => intel.updateTask(input)),
      deleteTask: payloadHandler(parseDeleteProjectTaskInput, ({ projectId, taskId }) => {
        intel.deleteTask(projectId, taskId);
      }),
      listDecisions: payloadHandler(parseProjectIdInput, ({ projectId }) => intel.listDecisions(projectId)),
      addDecision: payloadHandler(parseCreateProjectDecisionInput, (input) => intel.addDecision(input)),

      // ── Project X-Ray & Knowledge Graph ─────────────────────────────────
      runXRay: payloadHandler(parseProjectIdInput, async ({ projectId }) => {
        const project = service.projects.get(projectId);
        if (!project) throw new Error("Project not found.");
        const report = await runProjectXRay(
          projectId,
          project.folders.filter((f) => f.found).map((f) => f.path),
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
      diffWorktree: payloadHandler(parseProjectWorktreeDiffInput, ({ worktreePath }) =>
        getProjectWorktreeDiff(worktreePath),
      ),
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
      getDashboard: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.getDashboard(projectId)),
      updateConfig: payloadHandler(parseUpdateBossBotConfigInput, (input) => bossBot.updateConfig(input)),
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
      resolveApproval: payloadHandler(parseResolveBossBotApprovalInput, (input) => bossBot.resolveApproval(input)),
      analyzeMessages: payloadHandler(parseAnalyzeBossBotMessagesInput, (input) => bossBot.analyzeMessages(input)),
      refreshHealth: payloadHandler(parseBossBotProjectInput, ({ projectId }) => bossBot.refreshHealth(projectId)),
      addMemory: payloadHandler(parseAddBossBotMemoryInput, (input) => bossBot.addMemory(input)),
      exportLesson: payloadHandler(parseExportBossBotLessonInput, (input) => bossBot.exportCrossProjectLesson(input)),
      listLessons: payloadHandler(parseListBossBotLessonsInput, ({ projectId }) =>
        bossBot.listCrossProjectLessons(projectId),
      ),
    },
  };
}
