import {
  isScreenDiveMode,
  isScreenDiveProviderId,
  isScreenDiveSettingsPatch,
  type ScreenDiveListModelsInput,
  type ScreenDivePreviewInput,
  type ScreenDiveSendInput,
} from "@spark/contracts/ipc";
import { isDynamicRecord, isString } from "@spark/contracts/runtime-values";
import type { IpcMainInvokeEvent } from "electron";
import type { ScreenDiveService } from "../screen-dive-service";
import { authorizedHandler, type IpcGroupHandlers } from "./define-ipc-group";

export interface ScreenDiveIpcDependencies {
  screenDive: ScreenDiveService;
  mainRendererIds: () => ReadonlySet<number>;
}

function decodeVoid(value: unknown): undefined {
  if (value !== undefined) throw new Error("Expected no payload.");
  return undefined;
}

function decodeBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("Expected boolean value.");
  return value;
}

function decodeOptionalString(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (!isString(value)) throw new Error("Expected string value.");
  return value;
}

function decodeMode(value: unknown) {
  if (!isScreenDiveMode(value)) throw new Error("Invalid Screen Dive mode.");
  return value;
}

function decodeSendInput(value: unknown): ScreenDiveSendInput {
  if (
    !isDynamicRecord(value) ||
    !isString(value.prompt) ||
    (value.includeScreenshot !== undefined && typeof value.includeScreenshot !== "boolean")
  ) {
    throw new Error("Invalid Screen Dive prompt.");
  }
  const prompt = value.prompt.trim();
  if (!prompt) throw new Error("Prompt must not be empty.");
  return {
    prompt,
    ...(value.includeScreenshot !== undefined ? { includeScreenshot: value.includeScreenshot } : {}),
  };
}

function decodeListModelsInput(value: unknown): ScreenDiveListModelsInput {
  if (
    !isDynamicRecord(value) ||
    !isScreenDiveProviderId(value.provider) ||
    (value.baseUrl !== undefined && !isString(value.baseUrl)) ||
    (value.apiKey !== undefined && !isString(value.apiKey))
  ) {
    throw new Error("Invalid Screen Dive model list request.");
  }
  return {
    provider: value.provider,
    ...(value.baseUrl !== undefined ? { baseUrl: value.baseUrl } : {}),
    ...(value.apiKey !== undefined ? { apiKey: value.apiKey } : {}),
  };
}

function decodeSettingsPatch(value: unknown) {
  if (!isScreenDiveSettingsPatch(value)) throw new Error("Invalid Screen Dive settings patch.");
  return value;
}

function decodeMonitorIndex(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error("Invalid monitor index.");
  }
  return value;
}

function decodePreviewInput(value: unknown): ScreenDivePreviewInput | undefined {
  if (value === undefined) return undefined;
  if (
    !isDynamicRecord(value) ||
    (value.monitorIndex !== undefined &&
      (typeof value.monitorIndex !== "number" || !Number.isInteger(value.monitorIndex) || value.monitorIndex < 0)) ||
    (value.maxWidth !== undefined &&
      (typeof value.maxWidth !== "number" || !Number.isFinite(value.maxWidth) || value.maxWidth < 160))
  ) {
    throw new Error("Invalid Screen Dive preview request.");
  }
  return {
    ...(value.monitorIndex !== undefined ? { monitorIndex: value.monitorIndex } : {}),
    ...(value.maxWidth !== undefined ? { maxWidth: value.maxWidth } : {}),
  };
}

/**
 * Strictly user-only Screen Dive IPC handlers.
 * Every endpoint requires the caller to be the main window's top-level frame.
 * Never reachable from agents, MCP proxies, browser pages, extensions, or joined servers.
 */
export function screenDiveIpcHandlers({
  screenDive,
  mainRendererIds,
}: ScreenDiveIpcDependencies): Pick<IpcGroupHandlers, "screenDive"> {
  const fromMain = (event: IpcMainInvokeEvent) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame || !mainRendererIds().has(event.sender.id)) {
      throw new Error("Expected the main window.");
    }
  };

  return {
    screenDive: {
      getState: authorizedHandler(fromMain, decodeVoid, () => screenDive.getState()),
      getHistory: authorizedHandler(fromMain, decodeVoid, () => screenDive.getHistory()),
      ensureStarted: authorizedHandler(fromMain, decodeVoid, () => screenDive.ensureStarted()),
      restart: authorizedHandler(fromMain, decodeVoid, () => screenDive.restart()),
      getDiagnostics: authorizedHandler(fromMain, decodeVoid, () => screenDive.getDiagnostics()),
      openStudio: authorizedHandler(fromMain, decodeVoid, () => screenDive.openStudio()),
      setMode: authorizedHandler(fromMain, decodeMode, (_event, mode) => screenDive.setMode(mode)),
      setOverlayVisible: authorizedHandler(fromMain, decodeBoolean, (_event, visible) =>
        screenDive.setOverlayVisible(visible),
      ),
      setHudVisible: authorizedHandler(fromMain, decodeBoolean, (_event, visible) => screenDive.setHudVisible(visible)),
      setVoiceActive: authorizedHandler(fromMain, decodeBoolean, (_event, active) =>
        screenDive.setVoiceActive(active),
      ),
      emergencyStop: authorizedHandler(fromMain, decodeVoid, () => screenDive.emergencyStop()),
      resetEmergencyStop: authorizedHandler(fromMain, decodeVoid, () => screenDive.resetEmergencyStop()),
      sendPrompt: authorizedHandler(fromMain, decodeSendInput, (_event, input) => screenDive.sendPrompt(input)),
      pauseAssistant: authorizedHandler(fromMain, decodeVoid, () => screenDive.pauseAssistant()),
      resumeAssistant: authorizedHandler(fromMain, decodeVoid, () => screenDive.resumeAssistant()),
      stopAssistant: authorizedHandler(fromMain, decodeVoid, () => screenDive.stopAssistant()),
      clearHistory: authorizedHandler(fromMain, decodeVoid, () => screenDive.clearHistory()),
      capturePreview: authorizedHandler(fromMain, decodePreviewInput, (_event, input) =>
        screenDive.capturePreview(input),
      ),
      getMonitors: authorizedHandler(fromMain, decodeVoid, () => screenDive.getMonitors()),
      selectMonitor: authorizedHandler(fromMain, decodeMonitorIndex, (_event, index) =>
        screenDive.selectMonitor(index),
      ),
      testProvider: authorizedHandler(fromMain, decodeVoid, () => screenDive.testProvider()),
      updateSettings: authorizedHandler(fromMain, decodeSettingsPatch, (_event, patch) =>
        screenDive.updateSettings(patch),
      ),
      resetSettings: authorizedHandler(fromMain, decodeVoid, () => screenDive.resetSettings()),
      listOllamaModels: authorizedHandler(fromMain, decodeOptionalString, (_event, baseUrl) =>
        screenDive.listOllamaModels(baseUrl),
      ),
      listProviderModels: authorizedHandler(fromMain, decodeListModelsInput, (_event, input) =>
        screenDive.listProviderModels(input),
      ),
    },
  };
}
