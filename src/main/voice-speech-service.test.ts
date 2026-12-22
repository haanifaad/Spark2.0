import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SPEECH_MODEL_ID } from "@spark/contracts/ipc";
import type { SpeechModelFile } from "@spark/contracts/speech-models";
import { Effect } from "effect";
import { SpeechPreferenceStore } from "./speech-preference-store";
import { VOICE_RUNTIME_ADDON } from "./voice-model-service";
import type { VoiceSpeechHostProcess, VoiceSpeechRequest, VoiceSpeechResponse } from "./voice-speech-protocol";
import { VoiceSpeechService } from "./voice-speech-service";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("Plan 024 — VoiceSpeechService worker crash recovery & shutdown", () => {
  test("serializes requests, auto-restarts crashed worker on next request, and cleans up on shutdown", async () => {
    const root = await makeTempDir("spark-voice-svc-");
    const resourcesRoot = join(root, "resources");
    const modelDir = join(root, "models", SPEECH_MODEL_ID);
    const prefsPath = join(root, "speech-prefs.json");

    await mkdir(join(resourcesRoot, "runtime"), { recursive: true });
    await mkdir(modelDir, { recursive: true });
    await writeFile(join(resourcesRoot, "runtime", VOICE_RUNTIME_ADDON), "fake-addon");

    const dummyModelBytes = Buffer.from("fake-onnx-model-weights");
    const dummySha = createHash("sha256").update(dummyModelBytes).digest("hex");
    await writeFile(join(modelDir, "model.int8.onnx"), dummyModelBytes);
    const modelFiles: SpeechModelFile[] = [
      { name: "model.int8.onnx", url: "https://example.invalid/model.int8.onnx", bytes: dummyModelBytes.length, sha256: dummySha },
    ];

    const preferences = new SpeechPreferenceStore(prefsPath);
    const spawnedHosts: Array<{
      killed: boolean;
      crash: () => void;
      requests: VoiceSpeechRequest[];
    }> = [];

    const service = new VoiceSpeechService({
      resourcesRoot,
      modelDirectory: modelDir,
      preferences,
      modelFiles,
      apiKeys: {
        elevenlabs: { get: () => null } as never,
        xai: { get: () => null } as never,
      },
      spawnHost: (): VoiceSpeechHostProcess => {
        let onResponseListener: ((res: VoiceSpeechResponse) => void) | null = null;
        let onExitListener: (() => void) | null = null;
        const requests: VoiceSpeechRequest[] = [];
        const record = {
          killed: false,
          requests,
          crash: () => {
            onExitListener?.();
          },
        };
        spawnedHosts.push(record);

        return {
          send: (req) => {
            requests.push(req);
            // First host crashes mid-inference on its 2nd request!
            if (spawnedHosts.length === 1 && requests.length === 2) {
              queueMicrotask(() => record.crash());
              return;
            }
            queueMicrotask(() => {
              onResponseListener?.({
                id: req.id,
                pcm: new Uint8Array([10, 20, 30, 40]),
                sampleRate: 24_000,
              });
            });
          },
          onResponse: (listener) => {
            onResponseListener = listener;
          },
          onExit: (listener) => {
            onExitListener = listener;
          },
          kill: () => {
            record.killed = true;
            onExitListener?.();
          },
        };
      },
    });

    const status = await Effect.runPromise(service.getModelStatus());
    expect(status.phase).toBe("ready");

    // 1. First call succeeds on worker #1
    const first = await Effect.runPromise(service.speak({ text: "Hello world.", language: "en" }));
    expect(first.sampleRate).toBe(24_000);
    expect(spawnedHosts).toHaveLength(1);

    // 2. Second call crashes worker #1 cleanly (does not leave zombie host)
    await expect(Effect.runPromise(service.speak({ text: "Crash trigger.", language: "en" }))).rejects.toThrow();

    // 3. Third call auto-spawns worker #2 and succeeds!
    const third = await Effect.runPromise(service.speak({ text: "Recovered cleanly.", language: "en" }));
    expect(third.sampleRate).toBe(24_000);
    expect(spawnedHosts).toHaveLength(2);
    expect(spawnedHosts[1]?.killed).toBe(false);

    // 4. Shutdown kills active worker #2
    await Effect.runPromise(service.shutdown());
    expect(spawnedHosts[1]?.killed).toBe(true);
  });
});
