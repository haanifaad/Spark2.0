import {
  isScreenDiveMessage,
  isScreenDiveSettings,
  isScreenDiveState,
  isScreenDiveVoiceEvent,
  type ScreenDiveEvent,
  type ScreenDiveMessage,
  type ScreenDiveModelsResult,
  type ScreenDiveOllamaStatus,
  type ScreenDiveSettings,
  type ScreenDiveState,
} from "@spark/contracts/ipc";
import { isDynamicRecord, isString } from "@spark/contracts/runtime-values";

export function decodeScreenDiveState(value: unknown): ScreenDiveState {
  if (!isScreenDiveState(value)) throw new Error("Invalid Screen Dive state.");
  return value;
}

export function decodeScreenDiveSettings(value: unknown): ScreenDiveSettings {
  if (!isScreenDiveSettings(value)) throw new Error("Invalid Screen Dive settings.");
  return value;
}

export function decodeScreenDiveMessage(value: unknown): ScreenDiveMessage {
  if (!isScreenDiveMessage(value)) throw new Error("Invalid Screen Dive message.");
  return value;
}

export function decodeScreenDiveHistory(value: unknown): ScreenDiveMessage[] {
  if (!Array.isArray(value) || !value.every(isScreenDiveMessage)) {
    throw new Error("Invalid Screen Dive history.");
  }
  return value;
}

export function decodeScreenDiveOllamaStatus(value: unknown): ScreenDiveOllamaStatus {
  if (
    !isDynamicRecord(value) ||
    typeof value.available !== "boolean" ||
    !Array.isArray(value.models) ||
    !value.models.every(isString) ||
    (value.error !== undefined && !isString(value.error))
  ) {
    throw new Error("Invalid Screen Dive Ollama status.");
  }
  return {
    available: value.available,
    models: value.models,
    ...(value.error !== undefined ? { error: value.error } : {}),
  };
}

export function decodeScreenDiveModelsResult(value: unknown): ScreenDiveModelsResult {
  if (
    !isDynamicRecord(value) ||
    typeof value.ok !== "boolean" ||
    !Array.isArray(value.models) ||
    !value.models.every(isString) ||
    (value.error !== undefined && !isString(value.error))
  ) {
    throw new Error("Invalid Screen Dive models result.");
  }
  return {
    ok: value.ok,
    models: value.models,
    ...(value.error !== undefined ? { error: value.error } : {}),
  };
}

export function decodeScreenDiveEvent(value: unknown): ScreenDiveEvent {
  if (!isDynamicRecord(value) || !isString(value.type)) throw new Error("Invalid Screen Dive event.");
  if (value.type === "state" && isScreenDiveState(value.state)) {
    return { type: "state", state: value.state };
  }
  if (value.type === "message" && isScreenDiveMessage(value.message)) {
    return { type: "message", message: value.message };
  }
  if (value.type === "voice" && isScreenDiveVoiceEvent(value.event)) {
    return { type: "voice", event: value.event };
  }
  if (value.type === "emergency-stop" && isString(value.source)) {
    return { type: "emergency-stop", source: value.source };
  }
  throw new Error("Invalid Screen Dive event.");
}
