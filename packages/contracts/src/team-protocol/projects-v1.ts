export const PROJECTS_TEAM_CAPABILITY = "projects-v1";

export const PROJECTS_TEAM_ROUTES = {
  list: "/v1/projects/list",
  get: "/v1/projects/get",
  create: "/v1/projects/create",
  archive: "/v1/projects/archive",
  delete: "/v1/projects/delete",
  listTasks: "/v1/projects/tasks/list",
  createTask: "/v1/projects/tasks/create",
  listDecisions: "/v1/projects/decisions/list",
  getBossBotDashboard: "/v1/projects/boss-bot/dashboard",
  sendBossBotMessage: "/v1/projects/boss-bot/send-message",
  resolveBossBotApproval: "/v1/projects/boss-bot/resolve-approval",
  updateBossBotConfig: "/v1/projects/boss-bot/update-config",
  clearBossBotChat: "/v1/projects/boss-bot/clear-chat",
} as const;
