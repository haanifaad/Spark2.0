import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { createContext, createEffect, createMemo, createSignal, onSettled, type ParentProps, useContext } from "solid-js";

export interface ProjectsContextValue {
  projects: () => ProjectSummary[];
  activeProjectId: () => string | null;
  activeProject: () => ProjectSummary | null;
  bossBotOpen: () => boolean;
  bossBotStatus: () => BossBotStatus;
  bossBotPendingApprovals: () => number;
  setBossBotState: (status: BossBotStatus, pendingApprovals: number) => void;
  openBossBot: (projectId?: string) => void;
  closeBossBot: () => void;
  createProjectOpen: () => boolean;
  setCreateProjectOpen: (open: boolean) => void;
  selectProject: (projectId: string | null) => void;
  upsertProject: (project: ProjectSummary) => void;
  refreshProjects: () => Promise<void>;
  archiveProject: (projectId: string) => Promise<void>;
}

const ProjectsContext = createContext<ProjectsContextValue>();

export function ProjectsProvider(props: ParentProps) {
  const [projects, setProjects] = createSignal<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
  const [bossBotOpen, setBossBotOpen] = createSignal(false);
  const [bossBotStatus, setBossBotStatus] = createSignal<BossBotStatus>("idle");
  const [bossBotPendingApprovals, setBossBotPendingApprovals] = createSignal(0);
  const [createProjectOpen, setCreateProjectOpen] = createSignal(false);

  const activeProject = createMemo(() => {
    const id = activeProjectId();
    if (!id) return null;
    return projects().find((item) => item.id === id) ?? null;
  });

  const refreshProjects = async () => {
    const api = window.openbot?.projects;
    if (!api) return;
    const list = await api.list().catch(() => null);
    if (list) setProjects(list);
  };

  onSettled(() => {
    void refreshProjects();
  });

  const upsertProject = (project: ProjectSummary) => {
    setProjects((prev) => [project, ...prev.filter((item) => item.id !== project.id)]);
  };

  const selectProject = (projectId: string | null) => {
    setActiveProjectId(projectId);
    if (projectId === null) {
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
    }
  };

  createEffect(
    () => activeProjectId(),
    (projectId) => {
      if (!projectId) return;
      const api = window.openbot?.bossBot;
      if (!api) return;
      void api
        .getDashboard({ projectId })
        .then((snap) => {
          if (activeProjectId() !== projectId) return;
          setBossBotStatus(snap.config.status);
          setBossBotPendingApprovals(snap.approvals.filter((a) => a.status === "pending").length);
        })
        .catch(() => undefined);
    },
  );

  const openBossBot = (projectId?: string) => {
    if (projectId) setActiveProjectId(projectId);
    if (projectId || activeProjectId()) setBossBotOpen(true);
  };

  const closeBossBot = () => setBossBotOpen(false);

  const setBossBotState = (status: BossBotStatus, pendingApprovals: number) => {
    setBossBotStatus(status);
    setBossBotPendingApprovals(pendingApprovals);
  };

  const archiveProject = async (projectId: string) => {
    const api = window.openbot?.projects;
    if (!api) return;
    await api.archive({ projectId });
    setProjects((prev) => prev.filter((item) => item.id !== projectId));
    if (activeProjectId() === projectId) {
      setActiveProjectId(null);
      setBossBotOpen(false);
    }
  };

  const value: ProjectsContextValue = {
    projects,
    activeProjectId,
    activeProject,
    bossBotOpen,
    bossBotStatus,
    bossBotPendingApprovals,
    setBossBotState,
    openBossBot,
    closeBossBot,
    createProjectOpen,
    setCreateProjectOpen,
    selectProject,
    upsertProject,
    refreshProjects,
    archiveProject,
  };

  return <ProjectsContext value={value}>{props.children}</ProjectsContext>;
}

export function useProjects(): ProjectsContextValue {
  const ctx = useContext(ProjectsContext);
  if (!ctx) throw new Error("useProjects must be used inside ProjectsProvider.");
  return ctx;
}
