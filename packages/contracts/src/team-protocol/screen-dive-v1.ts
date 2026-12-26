import {
  isScreenDiveMessage,
  isScreenDiveState,
  SCREEN_DIVE_MODES,
} from "../ipc-screen-dive";
import {
  type AdminDecoder,
  adminRoute,
  boolean,
  empty,
  fields,
  list,
  oneOf,
  type OptionalRouteCodec,
  string,
} from "./admin-wire";
import type { TeamProtocolV2Json } from "./webrtc-framing";

export const SCREEN_DIVE_CAPABILITY = "screen-dive-v1";

export const SCREEN_DIVE_ROUTES = {
  state: "/v1/screen-dive/state",
  history: "/v1/screen-dive/history",
  mode: "/v1/screen-dive/mode",
  overlay: "/v1/screen-dive/overlay",
  hud: "/v1/screen-dive/hud",
  voice: "/v1/screen-dive/voice",
  prompt: "/v1/screen-dive/prompt",
  stop: "/v1/screen-dive/stop",
  emergencyStop: "/v1/screen-dive/emergency-stop",
  resetEmergencyStop: "/v1/screen-dive/reset-emergency-stop",
  openStudio: "/v1/screen-dive/open-studio",
  clearHistory: "/v1/screen-dive/clear-history",
} as const;

const screenDiveStateWire: AdminDecoder = (value) => {
  if (!isScreenDiveState(value)) throw new Error("Invalid ScreenDive state.");
  return value as unknown as TeamProtocolV2Json;
};

const screenDiveMessageWire: AdminDecoder = (value) => {
  if (!isScreenDiveMessage(value)) throw new Error("Invalid ScreenDive message.");
  return value as unknown as TeamProtocolV2Json;
};

export const SCREEN_DIVE_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [SCREEN_DIVE_ROUTES.state, adminRoute(empty, screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.history, adminRoute(empty, list(screenDiveMessageWire, 200))],
  [SCREEN_DIVE_ROUTES.mode, adminRoute(fields({ mode: oneOf(...SCREEN_DIVE_MODES) }), screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.overlay, adminRoute(fields({ visible: boolean }), screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.hud, adminRoute(fields({ visible: boolean }), screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.voice, adminRoute(fields({ active: boolean }), screenDiveStateWire)],
  [
    SCREEN_DIVE_ROUTES.prompt,
    adminRoute(fields({ prompt: string(16_000) }, { includeScreenshot: boolean }), screenDiveMessageWire),
  ],
  [SCREEN_DIVE_ROUTES.stop, adminRoute(empty, screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.emergencyStop, adminRoute(empty, screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.resetEmergencyStop, adminRoute(empty, screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.openStudio, adminRoute(empty, screenDiveStateWire)],
  [SCREEN_DIVE_ROUTES.clearHistory, adminRoute(empty, fields({ ok: boolean }))],
]);
