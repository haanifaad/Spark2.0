// @vitest-environment node

import { isScreenDiveDiagnostics, isScreenDiveState } from "@spark/contracts/ipc";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isValidImageDataUrl, ScreenDiveService } from "./screen-dive-service";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("ScreenDiveService recovery hardening", () => {
  it("defaults hybridLocalOffload to false, tracks startup stage, and exposes structured diagnostics", () => {
    const appData = makeTempDir("spark-sd-appdata-");
    const appPath = makeTempDir("spark-sd-app-");
    const svc = new ScreenDiveService({
      appDataPath: appData,
      appPath,
      resourcesPath: appPath,
      isPackaged: true,
      onEvent: () => {},
    });

    const state = svc.getState();
    expect(isScreenDiveState(state)).toBe(true);
    expect(state.installed).toBe(false);
    expect(state.startupStage).toBe("failed");
    expect(state.lastError?.code).toBe("ELECTRON_RUNTIME_ERROR");
    expect(state.settings.permissions.hybridLocalOffload).toBe(false);
    expect(state.settings.permissions.sparkBridgeEnabled).toBe(false);
    expect(state.providerReady).toBe(false);
    expect(state.error).toContain("Screen Dive");

    const diag = svc.getDiagnostics();
    expect(isScreenDiveDiagnostics(diag)).toBe(true);
    expect(diag.startupStage).toBe("failed");
    expect(diag.runtimeState).toBe("failed");
    expect(diag.bridgeConnected).toBe(false);
    expect(diag.protocolVersion).toBeNull();
    expect(diag.instanceId).toBeNull();
    expect(diag.startupDurationMs).toBeNull();
    expect(diag.recentLogs).toEqual([]);
  });

  it("rejects preview/pause/resume/invalid monitor honestly when stopped", async () => {
    const appData = makeTempDir("spark-sd-appdata-");
    const appPath = makeTempDir("spark-sd-app-");
    const svc = new ScreenDiveService({
      appDataPath: appData,
      appPath,
      resourcesPath: appPath,
      isPackaged: true,
      onEvent: () => {},
    });

    const preview = await svc.capturePreview();
    expect(preview.ok).toBe(false);
    expect(preview.errorCode).toBe("CAPTURE_ERROR");
    expect(preview.dataUrl).toBe("");

    await expect(svc.pauseAssistant()).rejects.toThrow("not running");
    await expect(svc.resumeAssistant()).rejects.toThrow("not running");
    await expect(svc.selectMonitor(-1)).rejects.toThrow("non-negative integer");

    const testRes = await svc.testProvider();
    expect(testRes.ok).toBe(false);
    expect(testRes.errorCode).toBe("ELECTRON_RUNTIME_ERROR");

    await expect(svc.restart()).rejects.toThrow("Screen Dive");
  });

  it("validates real JPEG and PNG binary headers in preview data URLs", () => {
    const realJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00]);
    const realPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48]);
    const bogus = Buffer.from("not-an-image-at-all-bytes");

    expect(isValidImageDataUrl(`data:image/jpeg;base64,${realJpeg.toString("base64")}`, "jpeg")).toBe(true);
    expect(isValidImageDataUrl(`data:image/png;base64,${realPng.toString("base64")}`, "png")).toBe(true);
    expect(isValidImageDataUrl(`data:image/jpeg;base64,${bogus.toString("base64")}`, "jpeg")).toBe(false);
    expect(isValidImageDataUrl(`data:image/png;base64,${realJpeg.toString("base64")}`, "png")).toBe(false);
    expect(isValidImageDataUrl("", "jpeg")).toBe(false);
    expect(isValidImageDataUrl("https://example.com/fake.jpg", "jpeg")).toBe(false);
  });

  it("rejects negative defaultMonitorIndex and clears stale providerHealth on settings update/reset", async () => {
    const appData = makeTempDir("spark-sd-appdata-");
    const appPath = makeTempDir("spark-sd-app-");
    const svc = new ScreenDiveService({
      appDataPath: appData,
      appPath,
      resourcesPath: appPath,
      isPackaged: true,
      onEvent: () => {},
    });

    const updated = await svc.updateSettings({ defaultMonitorIndex: -5 });
    expect(updated.defaultMonitorIndex).toBe(0);

    const changed = await svc.updateSettings({ ai: { provider: "ollama", model: "qwen3:4b", supportsVision: false } });
    expect(changed.ai.provider).toBe("ollama");
    expect(svc.getState().providerReady).toBe(false);
    expect(svc.getDiagnostics().providerHealth).toBeNull();

    await svc.resetSettings();
    expect(svc.getState().providerReady).toBe(false);
    expect(svc.getDiagnostics().providerHealth).toBeNull();
  });

  it("keeps isScreenDiveState backwards compatible with snapshots omitting optional recovery fields", () => {
    const appData = makeTempDir("spark-sd-appdata-");
    const appPath = makeTempDir("spark-sd-app-");
    const svc = new ScreenDiveService({
      appDataPath: appData,
      appPath,
      resourcesPath: appPath,
      isPackaged: true,
      onEvent: () => {},
    });
    const full = svc.getState();
    const { startupStage, lastError, protocolVersion, instanceId, providerReady, assistantState, ...legacy } = full;
    void startupStage;
    void lastError;
    void protocolVersion;
    void instanceId;
    void providerReady;
    void assistantState;
    expect(isScreenDiveState(legacy)).toBe(true);
  });
});
