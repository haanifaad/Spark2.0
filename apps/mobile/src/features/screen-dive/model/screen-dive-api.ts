import {
  isScreenDiveMessage,
  isScreenDiveState,
  type ScreenDiveMessage,
  type ScreenDiveMode,
  type ScreenDiveState,
} from "@spark/contracts/ipc";
import { isDynamicRecord, isString } from "@spark/contracts/runtime-values";
import { SCREEN_DIVE_ROUTES } from "@spark/contracts/team-protocol/screen-dive-v1";
import type { RemoteDesktopConnection } from "@/features/workspace/components/remote-team-transport";

function requireOk(status: number, body: unknown): void {
  if (status < 400) return;
  const message =
    isDynamicRecord(body) && isString(body.error) && body.error.trim().length > 0
      ? body.error
      : `ScreenDive request failed (HTTP ${status}).`;
  throw new Error(message);
}

function decodeState(value: unknown): ScreenDiveState {
  if (!isScreenDiveState(value)) throw new Error("Invalid ScreenDive state from host.");
  return value;
}

function decodeMessage(value: unknown): ScreenDiveMessage {
  if (!isScreenDiveMessage(value)) throw new Error("Invalid ScreenDive message from host.");
  return value;
}

function decodeHistory(value: unknown): ScreenDiveMessage[] {
  if (!Array.isArray(value)) throw new Error("Invalid ScreenDive history from host.");
  return value.map(decodeMessage);
}

export async function readScreenDiveState(connection: RemoteDesktopConnection): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.state, {});
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function readScreenDiveHistory(connection: RemoteDesktopConnection): Promise<ScreenDiveMessage[]> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.history, {});
  requireOk(answer.status, answer.body);
  return decodeHistory(answer.body);
}

export async function setScreenDiveMode(
  connection: RemoteDesktopConnection,
  mode: ScreenDiveMode,
): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.mode, { mode });
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function setScreenDiveOverlay(
  connection: RemoteDesktopConnection,
  visible: boolean,
): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.overlay, { visible });
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function setScreenDiveHud(
  connection: RemoteDesktopConnection,
  visible: boolean,
): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.hud, { visible });
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function setScreenDiveVoice(
  connection: RemoteDesktopConnection,
  active: boolean,
): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.voice, { active });
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function sendScreenDivePrompt(
  connection: RemoteDesktopConnection,
  prompt: string,
  includeScreenshot = true,
): Promise<ScreenDiveMessage> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.prompt, { prompt, includeScreenshot });
  requireOk(answer.status, answer.body);
  return decodeMessage(answer.body);
}

export async function stopScreenDiveAssistant(connection: RemoteDesktopConnection): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.stop, {});
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function triggerScreenDiveEmergencyStop(connection: RemoteDesktopConnection): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.emergencyStop, {});
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function resetScreenDiveEmergencyStop(connection: RemoteDesktopConnection): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.resetEmergencyStop, {});
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function openScreenDiveStudio(connection: RemoteDesktopConnection): Promise<ScreenDiveState> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.openStudio, {});
  requireOk(answer.status, answer.body);
  return decodeState(answer.body);
}

export async function clearScreenDiveHistory(connection: RemoteDesktopConnection): Promise<void> {
  const answer = await connection.fetchRaw("POST", SCREEN_DIVE_ROUTES.clearHistory, {});
  requireOk(answer.status, answer.body);
}
