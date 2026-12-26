import {
  isScreenDiveMode,
  type RemoteControlAccess,
  remoteControlAllowsRole,
} from "@spark/contracts/ipc";
import {
  SCREEN_DIVE_CAPABILITY,
  SCREEN_DIVE_ROUTES,
} from "@spark/contracts/team-protocol/screen-dive-v1";
import type { ScreenDiveService } from "../screen-dive-service";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson } from "./request-helpers";

export interface ScreenDiveRouteDependencies {
  screenDive?: (() => ScreenDiveService | undefined) | undefined;
  remoteControlAccess?: (() => RemoteControlAccess) | undefined;
}

/**
 * Strictly user-only ScreenDive remote control routes for SPARK mobile.
 * Requires the human member to be an owner or admin (and permitted by remoteControlAccess).
 * Never reachable by agents, bots, MCP servers, or automated workflows.
 */
export async function routeScreenDive(
  context: TeamApiRequestContext,
  { screenDive, remoteControlAccess }: ScreenDiveRouteDependencies,
): Promise<RouteOutcome> {
  const { method, url, capabilities, request, member, json } = context;
  if (!url.pathname.startsWith("/v1/screen-dive/")) return "unmatched";
  if (!capabilities.has(SCREEN_DIVE_CAPABILITY)) return "unmatched";

  const service = screenDive?.();
  if (!service) {
    throw new HttpError(503, "ScreenDive is not available on this host.");
  }

  if (member.role !== "owner" && member.role !== "admin") {
    throw new HttpError(403, "Only a server owner or admin can control ScreenDive.");
  }
  if (remoteControlAccess && !remoteControlAllowsRole(remoteControlAccess(), member.role)) {
    throw new HttpError(403, "Remote control is not permitted for your role.");
  }

  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.state) {
    return json(200, service.getState());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.history) {
    return json(200, service.getHistory());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.mode) {
    const body = await readJson(request);
    if (!isScreenDiveMode(body.mode)) throw new HttpError(400, "Invalid ScreenDive mode.");
    return json(200, await service.setMode(body.mode));
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.overlay) {
    const body = await readJson(request);
    if (typeof body.visible !== "boolean") throw new HttpError(400, "Expected boolean visible.");
    return json(200, await service.setOverlayVisible(body.visible));
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.hud) {
    const body = await readJson(request);
    if (typeof body.visible !== "boolean") throw new HttpError(400, "Expected boolean visible.");
    return json(200, await service.setHudVisible(body.visible));
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.voice) {
    const body = await readJson(request);
    if (typeof body.active !== "boolean") throw new HttpError(400, "Expected boolean active.");
    return json(200, await service.setVoiceActive(body.active));
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.prompt) {
    const body = await readJson(request);
    if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 16_000) {
      throw new HttpError(400, "Prompt must be a non-empty string up to 16000 characters.");
    }
    if (
      body.includeScreenshot !== undefined &&
      body.includeScreenshot !== null &&
      typeof body.includeScreenshot !== "boolean"
    ) {
      throw new HttpError(400, "Expected boolean includeScreenshot.");
    }
    const includeScreenshot = body.includeScreenshot ?? true;
    return json(200, await service.sendPrompt({ prompt: body.prompt.trim(), includeScreenshot }));
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.stop) {
    return json(200, await service.stopAssistant());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.emergencyStop) {
    return json(200, await service.emergencyStop());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.resetEmergencyStop) {
    return json(200, await service.resetEmergencyStop());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.openStudio) {
    return json(200, await service.openStudio());
  }
  if (method === "POST" && url.pathname === SCREEN_DIVE_ROUTES.clearHistory) {
    await service.clearHistory();
    return json(200, { ok: true });
  }

  return "unmatched";
}
