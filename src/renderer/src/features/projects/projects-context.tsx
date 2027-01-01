import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import type { ProjectSummary } from "@spark/contracts/ipc-projects";
import { PROJECTS_TEAM_CAPABILITY } from "@spark/contracts/team-protocol/projects-v1";
import { createContext, createEffect, createMemo, createSignal, onSettled, type ParentProps, useContext } from "solid-js";
import { useServers } from "../servers/servers-context";

export interface ProjectsContextValue {
  projects: () => ProjectSummary[];
  activeProjectId: () => string | null;
  activeProject: () => ProjectSummary | null;
  isLocalServer: () => boolean;
  isRemoteHost: () => boolean;
  projectsSupported: () => boolean;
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
  refreshProjects: (supported?: boolean, serverId?: string) => Promise<void>;
  archiveProject: (projectId: string) => Promise<void>;
}

const ProjectsContext = createContext<ProjectsContextValue>();

export function ProjectsProvider(props: ParentProps) {
  const { activeServer, activeServerId, activeServerSupportsCapability } = useServers();
  const [projects, setProjects] = createSignal<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
  const [bossBotOpen, setBossBotOpen] = createSignal(false);
  const [bossBotStatus, setBossBotStatus] = createSignal<BossBotStatus>("idle");
  const [bossBotPendingApprovals, setBossBotPendingApprovals] = createSignal(0);
  const [createProjectOpen, setCreateProjectOpen] = createSignal(false);
  let dashboardRequestSeq = 0;

  const isLocalServer = createMemo(() => activeServer()?.kind !== "remote");
  const isRemoteHost = createMemo(() => activeServer()?.kind === "remote");
  const projectsSupported = createMemo(
    () => activeServer()?.kind !== "remote" || activeServerSupportsCapability(PROJECTS_TEAM_CAPABILITY),
  );

  const activeProject = createMemo(() => {
    if (!projectsSupported()) return null;
    const id = activeProjectId();
    if (!id) return null;
    return projects().find((item) => item.id === id) ?? null;
  });

  const refreshProjects = async (supported = projectsSupported(), serverId = activeServerId()) => {
    if (!supported) {
      setProjects([]);
      setActiveProjectId(null);
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
      return;
    }
    const api = window.openbot?.projects;
    if (!api) return;
    const list = await api.list(serverId).catch(() => null);
    if (list && projectsSupported() && activeServerId() === serverId) setProjects(list);
  };

  onSettled(() => {
    void refreshProjects(projectsSupported(), activeServerId());
  });

  createEffect(
    () => ({ supported: projectsSupported(), serverId: activeServerId() }),
    ({ supported, serverId }) => {
      dashboardRequestSeq += 1;
      setActiveProjectId(null);
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
      setCreateProjectOpen(false);
      if (!supported) {
        setProjects([]);
      } else {
        void refreshProjects(true, serverId);
      }
    },
  );

  const upsertProject = (project: ProjectSummary) => {
    setProjects((prev) => [project, ...prev.filter((item) => item.id !== project.id)]);
  };

  const selectProject = (projectId: string | null) => {
    if (projectId !== null && !projectsSupported()) return;
    setActiveProjectId(projectId);
    if (projectId === null) {
      dashboardRequestSeq += 1;
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
    }
  };

  createEffect(
    () => (projectsSupported() ? { projectId: activeProjectId(), serverId: activeServerId() } : null),
    (target) => {
      if (!target?.projectId) return;
      const { projectId, serverId } = target;
      const api = window.openbot?.bossBot;
      if (!api) return;
      const requestId = ++dashboardRequestSeq;
      void api
        .getDashboard({ projectId }, serverId)
        .then((snap) => {
          if (
            requestId !== dashboardRequestSeq ||
            activeProjectId() !== projectId ||
            activeServerId() !== serverId ||
            !projectsSupported()
          ) {
            return;
          }
          setBossBotStatus(snap.config.status);
          setBossBotPendingApprovals(snap.approvals.filter((a) => a.status === "pending").length);
        })
        .catch(() => undefined);
    },
  );

  const openBossBot = (projectId?: string) => {
    if (!projectsSupported()) return;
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
    await api.archive({ projectId }, activeServerId());
    setProjects((prev) => prev.filter((item) => item.id !== projectId));
    if (activeProjectId() === projectId) {
      dashboardRequestSeq += 1;
      setActiveProjectId(null);
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
    }
  };

  const value: ProjectsContextValue = {
    projects,
    activeProjectId,
    activeProject,
    isLocalServer,
    isRemoteHost,
    projectsSupported,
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
