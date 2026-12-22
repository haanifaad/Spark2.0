import { describe, expect, test } from "vitest";
import { StreamingSentenceChunker } from "./sentence-chunker";
import {
  mapVoiceSessionToPillPhase,
  type VoiceAudioInput,
  VoiceSessionController,
  type VoiceSttAdapter,
  type VoiceTtsAdapter,
} from "./voice-session-controller";

const SAMPLE_AUDIO: VoiceAudioInput = {
  pcmOrBlob: new Uint8Array([1, 2, 3, 4]),
  sampleRate: 16_000,
  durationMs: 1_200,
};

function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (err: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("Plan 024 — StreamingSentenceChunker", () => {
  test("splits streaming deltas at real sentence boundaries while skipping code blocks and preserving abbreviations/decimals", () => {
    const chunker = new StreamingSentenceChunker({ minChunkChars: 10 });

    expect(chunker.pushDelta("Dr. Smith checked ")).toEqual([]);
    expect(chunker.pushDelta("version 3.14 on e.g. Chrome. Next, ")).toEqual([
      "Dr. Smith checked version 3.14 on e.g. Chrome.",
    ]);

    // Inline code and URLs do not trigger spurious splits; fenced code block is skipped cleanly
    expect(chunker.pushDelta("we skip `config.json` and ```ts\nconsole.log('hi.');\n```\nThen we finish!")).toEqual([
      "Next, we skip config.json and.",
      "Then we finish!",
    ]);
    expect(chunker.flush()).toEqual([]);
  });

  test("splits multi-line markdown headings, links, and CJK sentences cleanly", () => {
    const chunker = new StreamingSentenceChunker({ minChunkChars: 3 });
    const out1 = chunker.pushDelta("## Daily Summary\nCheck [the report](https://example.com/a.html) now! 你好。今天怎么样？");
    const out2 = chunker.flush();
    expect([...out1, ...out2]).toEqual(["Daily Summary.", "Check the report now!", "你好。", "今天怎么样？"]);
  });

  test("resets buffered partial text and open fences on barge-in", () => {
    const chunker = new StreamingSentenceChunker({ minChunkChars: 8 });
    expect(chunker.pushDelta("```python\nprint('hello')")).toEqual([]);
    chunker.reset();
    expect(chunker.pushDelta("Clean sentence after reset.")).toEqual(["Clean sentence after reset."]);
  });
});

describe("Plan 024 — VoiceSessionController FSM & Barge-In", () => {
  test("walks idle -> listening -> transcribing -> thinking -> speaking -> idle and starts speaking before turn completes", async () => {
    const phases: string[] = [];
    const spoken: string[] = [];
    let currentTime = 1_000;
    const sendGate = deferred<void>();

    const stt: VoiceSttAdapter = {
      providerId: "local-sherpa",
      transcribe: async () => "What is the weather?",
    };
    const tts: VoiceTtsAdapter = {
      providerId: "local-supertonic",
      speak: async (text) => {
        spoken.push(text);
      },
      stop: () => undefined,
    };

    const controller = new VoiceSessionController({
      stt,
      tts,
      dispatcher: {
        sendTranscript: async (transcript) => {
          expect(transcript).toBe("What is the weather?");
          await sendGate.promise;
        },
      },
      minPttPressMs: 200,
      doublePressDebounceMs: 150,
      now: () => currentTime,
    });

    controller.subscribe((snap) => phases.push(snap.phase));
    expect(await controller.pressPtt()).toBe(true);
    // Double press within debounce window is ignored
    currentTime += 50;
    expect(await controller.pressPtt()).toBe(false);

    currentTime += 400;
    const releasePromise = controller.releasePtt(SAMPLE_AUDIO);
    sendGate.resolve();
    await releasePromise;

    expect(controller.getSnapshot().phase).toBe("thinking");
    // Stream first complete sentence before turn completes -> enters speaking immediately
    controller.pushAssistantDelta("It is sunny outside right now. ");
    await Promise.resolve();
    await Promise.resolve();
    expect(spoken).toEqual(["It is sunny outside right now."]);

    controller.pushAssistantDelta("Enjoy your afternoon");
    await controller.completeAssistantTurn();

    expect(spoken).toEqual(["It is sunny outside right now.", "Enjoy your afternoon."]);
    expect(controller.getSnapshot().phase).toBe("idle");
    expect(phases).toContain("listening");
    expect(phases).toContain("transcribing");
    expect(phases).toContain("thinking");
    expect(phases).toContain("speaking");
    expect(mapVoiceSessionToPillPhase("speaking")).toBe("speaking");
    expect(mapVoiceSessionToPillPhase("transcribing")).toBe("thinking");
  });

  test("bargeIn aborts in-flight TTS & LLM turn, drops queued sentences, and ignores stale epoch deltas", async () => {
    let stopCalls = 0;
    let abortTurnCalls = 0;
    let capturedAbortSignal: AbortSignal | undefined;
    const ttsGate = deferred<void>();
    const spoken: string[] = [];

    const controller = new VoiceSessionController({
      stt: {
        providerId: "local-sherpa",
        transcribe: async () => "Tell me a long story",
      },
      tts: {
        providerId: "local-supertonic",
        speak: async (text, signal) => {
          spoken.push(text);
          capturedAbortSignal = signal;
          await ttsGate.promise;
        },
        stop: () => {
          stopCalls += 1;
        },
      },
      dispatcher: {
        sendTranscript: async () => undefined,
        abortTurn: () => {
          abortTurnCalls += 1;
        },
      },
      minPttPressMs: 50,
      doublePressDebounceMs: 0,
      now: () => Date.now(),
    });

    await controller.pressPtt();
    await controller.releasePtt(SAMPLE_AUDIO);
    const oldEpoch = controller.getSnapshot().epoch;

    controller.pushAssistantDelta("Sentence one is long enough. Sentence two is queued. Sentence three waits.");
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot().phase).toBe("speaking");
    expect(controller.getSnapshot().queuedSentences).toBeGreaterThanOrEqual(1);

    await controller.bargeIn();
    ttsGate.resolve();
    await Promise.resolve();

    expect(stopCalls).toBe(1);
    expect(abortTurnCalls).toBe(1);
    expect(capturedAbortSignal?.aborted).toBe(true);
    expect(controller.getSnapshot().phase).toBe("listening");
    expect(controller.getSnapshot().queuedSentences).toBe(0);
    expect(controller.getSnapshot().epoch).toBeGreaterThan(oldEpoch);

    // Late delta carrying oldEpoch must be ignored cleanly
    controller.pushAssistantDelta("Stale sentence from interrupted turn.", oldEpoch);
    expect(spoken).toEqual(["Sentence one is long enough."]);
  });

  test("ignores short accidental PTT tap, returns to idle on empty transcript, and re-arms in continuous hands-free VAD", async () => {
    let timeMs = 5_000;
    let transcriptResult = "   ";
    let startCaptureCount = 0;

    const controller = new VoiceSessionController({
      stt: {
        providerId: "groq-whisper",
        transcribe: async () => transcriptResult,
      },
      tts: {
        providerId: "cloud-xai",
        speak: async () => undefined,
        stop: () => undefined,
      },
      dispatcher: {
        sendTranscript: async () => undefined,
      },
      minPttPressMs: 250,
      doublePressDebounceMs: 50,
      now: () => timeMs,
      onStartCapture: () => {
        startCaptureCount += 1;
      },
    });

    // Accidental short press < 250ms returns cleanly to idle without calling STT
    await controller.pressPtt();
    timeMs += 60;
    await controller.releasePtt({ pcmOrBlob: new Uint8Array(4), durationMs: 60 });
    expect(controller.getSnapshot().phase).toBe("idle");

    // Empty transcript returns to idle
    timeMs += 200;
    await controller.pressPtt();
    timeMs += 500;
    await controller.releasePtt(SAMPLE_AUDIO);
    expect(controller.getSnapshot().phase).toBe("idle");

    // Continuous hands-free VAD re-arms listening after speaking drains
    controller.setTriggerMode("hands-free-vad", true);
    transcriptResult = "Keep going in hands free mode";
    await controller.onVadSpeechStart();
    await controller.onVadSpeechEnd(SAMPLE_AUDIO);
    controller.pushAssistantDelta("Sure, listening again right after this sentence.");
    await controller.completeAssistantTurn();
    expect(controller.getSnapshot().phase).toBe("listening");
    expect(startCaptureCount).toBeGreaterThanOrEqual(4);
  });
});
