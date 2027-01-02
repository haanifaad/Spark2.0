import type { BossBotStatus } from "@spark/contracts/ipc-boss-bot";
import type { ProjectAgentMembership, ProjectSummary } from "@spark/contracts/ipc-projects";
import { PROJECTS_TEAM_CAPABILITY } from "@spark/contracts/team-protocol/projects-v1";
import { createContext, createEffect, createMemo, createSignal, onSettled, type ParentProps, useContext } from "solid-js";
import { useServers } from "../servers/servers-context";

const EXPANDED_PROJECTS_STORAGE_KEY = "spark:expanded-project-ids";

function readExpandedProjectIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(EXPANDED_PROJECTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function writeExpandedProjectIds(ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(EXPANDED_PROJECTS_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore storage errors
  }
}

export interface ProjectsContextValue {
  projects: () => ProjectSummary[];
  activeProjectId: () => string | null;
  activeProject: () => ProjectSummary | null;
  agentMemberships: () => ProjectAgentMembership[];
  assignedAgentIds: () => ReadonlySet<string>;
  agentIdsByProjectId: () => ReadonlyMap<string, ReadonlySet<string>>;
  projectIdForAgent: (agentId: string) => string | null;
  pendingAgentProjectId: () => string | null;
  setPendingAgentProjectId: (projectId: string | null) => void;
  expandedProjectIds: () => ReadonlySet<string>;
  toggleProjectExpanded: (projectId: string) => void;
  expandProject: (projectId: string) => void;
  refreshAgentMemberships: (supported?: boolean, serverId?: string) => Promise<void>;
  assignAgentToProject: (projectId: string, agentId: string, workingDirectory?: string | null) => Promise<ProjectAgentMembership>;
  removeAgentFromProject: (projectId: string, agentId: string) => Promise<void>;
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
  const [agentMemberships, setAgentMemberships] = createSignal<ProjectAgentMembership[]>([]);
  const [activeProjectId, setActiveProjectId] = createSignal<string | null>(null);
  const [pendingAgentProjectId, setPendingAgentProjectId] = createSignal<string | null>(null);
  const [expandedProjectIds, setExpandedProjectIds] = createSignal<ReadonlySet<string>>(readExpandedProjectIds());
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

  const activeProjectIdsSet = createMemo(() => new Set(projects().map((p) => p.id)));

  const assignedAgentIds = createMemo<ReadonlySet<string>>(() => {
    const validProjects = activeProjectIdsSet();
    const out = new Set<string>();
    for (const m of agentMemberships()) {
      if (validProjects.has(m.projectId)) out.add(m.agentId);
    }
    return out;
  });

  const agentIdsByProjectId = createMemo<ReadonlyMap<string, ReadonlySet<string>>>(() => {
    const validProjects = activeProjectIdsSet();
    const map = new Map<string, Set<string>>();
    for (const m of agentMemberships()) {
      if (!validProjects.has(m.projectId)) continue;
      let set = map.get(m.projectId);
      if (!set) {
        set = new Set<string>();
        map.set(m.projectId, set);
      }
      set.add(m.agentId);
    }
    return map;
  });

  const projectIdForAgent = (agentId: string): string | null => {
    const validProjects = activeProjectIdsSet();
    const found = agentMemberships().find((m) => m.agentId === agentId && validProjects.has(m.projectId));
    return found?.projectId ?? null;
  };

  const expandProject = (projectId: string) => {
    setExpandedProjectIds((prev) => {
      if (prev.has(projectId)) return prev;
      const next = new Set(prev);
      next.add(projectId);
      writeExpandedProjectIds(next);
      return next;
    });
  };

  const toggleProjectExpanded = (projectId: string) => {
    setExpandedProjectIds((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      writeExpandedProjectIds(next);
      return next;
    });
  };

  const refreshAgentMemberships = async (supported = projectsSupported(), serverId = activeServerId()) => {
    if (!supported) {
      setAgentMemberships([]);
      return;
    }
    const api = window.openbot?.projects;
    if (!api?.listAgentMemberships) return;
    const list = await api.listAgentMemberships(serverId).catch(() => null);
    if (list && projectsSupported() && activeServerId() === serverId) {
      setAgentMemberships(list);
    }
  };

  const assignAgentToProject = async (
    projectId: string,
    agentId: string,
    workingDirectory?: string | null,
  ): Promise<ProjectAgentMembership> => {
    const api = window.openbot?.projects;
    if (!api) throw new Error("Projects API is unavailable.");
    const saved = await api.assignAgent(
      { projectId, agentId, ...(workingDirectory !== undefined ? { workingDirectory } : {}) },
      activeServerId(),
    );
    setAgentMemberships((prev) => [...prev.filter((m) => m.agentId !== saved.agentId), saved]);
    expandProject(projectId);
    return saved;
  };

  const removeAgentFromProject = async (projectId: string, agentId: string): Promise<void> => {
    const api = window.openbot?.projects;
    if (!api) throw new Error("Projects API is unavailable.");
    await api.removeAgent({ projectId, agentId }, activeServerId());
    setAgentMemberships((prev) => prev.filter((m) => !(m.projectId === projectId && m.agentId === agentId)));
  };

  const refreshProjects = async (supported = projectsSupported(), serverId = activeServerId()) => {
    if (!supported) {
      setProjects([]);
      setAgentMemberships([]);
      setActiveProjectId(null);
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
      return;
    }
    const api = window.openbot?.projects;
    if (!api) return;
    const [list] = await Promise.all([
      api.list(serverId).catch(() => null),
      refreshAgentMemberships(supported, serverId),
    ]);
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
      setPendingAgentProjectId(null);
      setBossBotOpen(false);
      setBossBotStatus("idle");
      setBossBotPendingApprovals(0);
      setCreateProjectOpen(false);
      if (!supported) {
        setProjects([]);
        setAgentMemberships([]);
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
    if (projectId !== null) expandProject(projectId);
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
    if (projectId) {
      setActiveProjectId(projectId);
      expandProject(projectId);
    }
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
    agentMemberships,
    assignedAgentIds,
    agentIdsByProjectId,
    projectIdForAgent,
    pendingAgentProjectId,
    setPendingAgentProjectId,
    expandedProjectIds,
    toggleProjectExpanded,
    expandProject,
    refreshAgentMemberships,
    assignAgentToProject,
    removeAgentFromProject,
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
