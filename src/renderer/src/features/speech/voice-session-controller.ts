import type { VoicePhase } from "@spark/ui/features/conversation/VoicePill";
import { StreamingSentenceChunker } from "./sentence-chunker";

export type VoiceSessionPhase = "idle" | "listening" | "transcribing" | "thinking" | "speaking" | "error";
export type VoiceTriggerMode = "push-to-talk" | "hands-free-vad";
export type VoiceSttProviderId = "local-sherpa" | "elevenlabs-scribe-stream" | "groq-whisper" | "custom-voice-server";
export type VoiceTtsProviderId = "local-supertonic" | "cloud-elevenlabs" | "cloud-xai" | "system";

export interface VoiceAudioInput {
  pcmOrBlob: Uint8Array;
  sampleRate?: number;
  durationMs: number;
  mimeType?: string;
}

export interface VoiceSttAdapter {
  readonly providerId: VoiceSttProviderId;
  transcribe(audio: VoiceAudioInput, signal: AbortSignal): Promise<string>;
}

export interface VoiceTtsAdapter {
  readonly providerId: VoiceTtsProviderId;
  speak(text: string, signal: AbortSignal): Promise<void>;
  stop(): void;
}

export interface VoiceTurnDispatcher {
  sendTranscript(transcript: string, signal: AbortSignal): Promise<void>;
  abortTurn?: () => void;
}

export interface VoiceSessionControllerOptions {
  stt: VoiceSttAdapter;
  tts: VoiceTtsAdapter;
  dispatcher: VoiceTurnDispatcher;
  triggerMode?: VoiceTriggerMode;
  continuousHandsFree?: boolean;
  minPttPressMs?: number;
  doublePressDebounceMs?: number;
  now?: () => number;
  onStartCapture?: () => Promise<void> | void;
  onStopCapture?: () => Promise<void> | void;
}

export interface VoiceSessionSnapshot {
  phase: VoiceSessionPhase;
  triggerMode: VoiceTriggerMode;
  sttProvider: VoiceSttProviderId;
  ttsProvider: VoiceTtsProviderId;
  epoch: number;
  talking: boolean;
  transcript: string;
  activeSentence: string | null;
  queuedSentences: number;
  error: string | null;
  levels: readonly number[];
}

export function mapVoiceSessionToPillPhase(phase: VoiceSessionPhase): VoicePhase {
  switch (phase) {
    case "listening":
      return "listening";
    case "transcribing":
    case "thinking":
      return "thinking";
    case "speaking":
      return "speaking";
    case "error":
      return "offline";
    case "idle":
      return "listening";
  }
}

export class VoiceSessionController {
  private readonly chunker = new StreamingSentenceChunker();
  private readonly listeners = new Set<(snapshot: VoiceSessionSnapshot) => void>();
  private readonly speechQueue: string[] = [];
  private readonly now: () => number;
  private readonly minPttPressMs: number;
  private readonly doublePressDebounceMs: number;

  private epoch = 0;
  private phase: VoiceSessionPhase = "idle";
  private triggerMode: VoiceTriggerMode;
  private continuousHandsFree: boolean;
  private transcript = "";
  private activeSentence: string | null = null;
  private error: string | null = null;
  private levels: readonly number[] = [];

  private pressStartedAtMs: number | null = null;
  private lastPressAtMs = -Infinity;
  private turnAbort: AbortController | null = null;
  private playbackPump: Promise<void> | null = null;
  private turnStreamOpen = false;
  private disposed = false;

  constructor(private readonly options: VoiceSessionControllerOptions) {
    this.triggerMode = options.triggerMode ?? "push-to-talk";
    this.continuousHandsFree = options.continuousHandsFree ?? false;
    this.minPttPressMs = options.minPttPressMs ?? 200;
    this.doublePressDebounceMs = options.doublePressDebounceMs ?? 150;
    this.now = options.now ?? (() => Date.now());
  }

  getSnapshot(): VoiceSessionSnapshot {
    return {
      phase: this.phase,
      triggerMode: this.triggerMode,
      sttProvider: this.options.stt.providerId,
      ttsProvider: this.options.tts.providerId,
      epoch: this.epoch,
      talking: this.phase === "listening",
      transcript: this.transcript,
      activeSentence: this.activeSentence,
      queuedSentences: this.speechQueue.length,
      error: this.error,
      levels: this.levels,
    };
  }

  subscribe(listener: (snapshot: VoiceSessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setTriggerMode(mode: VoiceTriggerMode, continuousHandsFree = this.continuousHandsFree): void {
    this.triggerMode = mode;
    this.continuousHandsFree = continuousHandsFree;
    this.emit();
  }

  updateLevels(levels: readonly number[]): void {
    this.levels = levels;
    this.emit();
  }

  async pressPtt(): Promise<boolean> {
    if (this.disposed) return false;
    const nowMs = this.now();
    if (nowMs - this.lastPressAtMs < this.doublePressDebounceMs) {
      return false;
    }
    this.lastPressAtMs = nowMs;

    if (this.phase === "speaking" || this.phase === "thinking") {
      await this.bargeIn();
      this.pressStartedAtMs = nowMs;
      return true;
    }
    if (this.phase === "listening") return false;

    this.epoch += 1;
    this.error = null;
    this.transcript = "";
    this.pressStartedAtMs = nowMs;
    this.phase = "listening";
    this.emit();
    await this.options.onStartCapture?.();
    return true;
  }

  async releasePtt(audio: VoiceAudioInput | null): Promise<void> {
    if (this.disposed || this.phase !== "listening") return;
    const startedAt = this.pressStartedAtMs;
    this.pressStartedAtMs = null;
    const elapsedMs = startedAt === null ? this.minPttPressMs : this.now() - startedAt;

    await this.options.onStopCapture?.();

    if (!audio || (elapsedMs < this.minPttPressMs && audio.durationMs < this.minPttPressMs)) {
      this.transitionToIdle();
      return;
    }

    await this.processCapturedAudio(audio);
  }

  async onVadSpeechStart(): Promise<void> {
    if (this.disposed || this.triggerMode !== "hands-free-vad") return;
    if (this.phase === "speaking" || this.phase === "thinking") {
      await this.bargeIn();
      return;
    }
    if (this.phase !== "idle") return;
    this.epoch += 1;
    this.error = null;
    this.transcript = "";
    this.phase = "listening";
    this.emit();
    await this.options.onStartCapture?.();
  }

  async onVadSpeechEnd(audio: VoiceAudioInput | null): Promise<void> {
    if (this.disposed || this.phase !== "listening") return;
    await this.options.onStopCapture?.();
    if (!audio || audio.durationMs <= 0) {
      this.transitionToIdle();
      return;
    }
    await this.processCapturedAudio(audio);
  }

  pushAssistantDelta(delta: string, expectedEpoch = this.epoch): void {
    if (this.disposed || expectedEpoch !== this.epoch) return;
    if (this.phase !== "thinking" && this.phase !== "speaking") return;
    const sentences = this.chunker.pushDelta(delta);
    this.enqueueSentences(sentences);
  }

  async completeAssistantTurn(expectedEpoch = this.epoch): Promise<void> {
    if (this.disposed || expectedEpoch !== this.epoch) return;
    this.turnStreamOpen = false;
    const trailing = this.chunker.flush();
    this.enqueueSentences(trailing);

    if (this.playbackPump) {
      await this.playbackPump;
      if (expectedEpoch !== this.epoch || this.disposed) return;
    }

    if (this.phase === "thinking" || this.phase === "speaking") {
      await this.finishCycle(expectedEpoch);
    }
  }

  async bargeIn(): Promise<void> {
    if (this.disposed) return;
    this.abortInFlightWork();
    this.options.dispatcher.abortTurn?.();
    this.epoch += 1;
    this.error = null;
    this.transcript = "";
    this.phase = "listening";
    this.emit();
    await this.options.onStartCapture?.();
  }

  async cancel(): Promise<void> {
    if (this.disposed) return;
    const wasListening = this.phase === "listening";
    this.abortInFlightWork();
    if (wasListening) {
      await this.options.onStopCapture?.();
    }
    this.options.dispatcher.abortTurn?.();
    this.epoch += 1;
    this.transitionToIdle();
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.cancel();
    this.listeners.clear();
  }

  private async processCapturedAudio(audio: VoiceAudioInput): Promise<void> {
    const ownEpoch = this.epoch;
    this.phase = "transcribing";
    this.emit();

    const abort = new AbortController();
    this.turnAbort = abort;

    try {
      const text = (await this.options.stt.transcribe(audio, abort.signal)).trim();
      if (this.disposed || ownEpoch !== this.epoch || abort.signal.aborted) return;

      if (!text) {
        this.transitionToIdle();
        return;
      }

      this.transcript = text;
      this.turnStreamOpen = true;
      this.phase = "thinking";
      this.emit();

      await this.options.dispatcher.sendTranscript(text, abort.signal);
    } catch (error) {
      if (this.disposed || ownEpoch !== this.epoch || abort.signal.aborted) return;
      this.abortInFlightWork();
      this.phase = "error";
      this.error = error instanceof Error ? error.message : String(error);
      this.emit();
    } finally {
      if (this.turnAbort === abort) {
        this.turnAbort = null;
      }
    }
  }

  private enqueueSentences(sentences: readonly string[]): void {
    if (sentences.length === 0) return;
    this.speechQueue.push(...sentences);
    if (!this.playbackPump) {
      this.playbackPump = this.runPlaybackLoop(this.epoch).finally(() => {
        this.playbackPump = null;
      });
    } else {
      this.emit();
    }
  }

  private async runPlaybackLoop(ownEpoch: number): Promise<void> {
    while (this.speechQueue.length > 0 && !this.disposed && ownEpoch === this.epoch) {
      const nextSentence = this.speechQueue.shift();
      if (!nextSentence) continue;

      this.activeSentence = nextSentence;
      this.phase = "speaking";
      this.emit();

      const speakAbort = this.turnAbort ?? new AbortController();
      if (!this.turnAbort) {
        this.turnAbort = speakAbort;
      }

      try {
        await this.options.tts.speak(nextSentence, speakAbort.signal);
      } catch (error) {
        if (this.disposed || ownEpoch !== this.epoch || speakAbort.signal.aborted) return;
        this.abortInFlightWork();
        this.phase = "error";
        this.error = error instanceof Error ? error.message : String(error);
        this.emit();
        return;
      }
    }

    if (this.disposed || ownEpoch !== this.epoch) return;
    this.activeSentence = null;
    if (!this.turnStreamOpen && this.phase === "speaking") {
      await this.finishCycle(ownEpoch);
    } else {
      this.emit();
    }
  }

  private async finishCycle(ownEpoch: number): Promise<void> {
    if (this.disposed || ownEpoch !== this.epoch) return;
    if (this.triggerMode === "hands-free-vad" && this.continuousHandsFree) {
      this.epoch += 1;
      this.activeSentence = null;
      this.phase = "listening";
      this.emit();
      await this.options.onStartCapture?.();
      return;
    }
    this.transitionToIdle();
  }

  private abortInFlightWork(): void {
    this.turnStreamOpen = false;
    this.speechQueue.length = 0;
    this.activeSentence = null;
    this.pressStartedAtMs = null;
    this.chunker.reset();
    if (this.turnAbort) {
      this.turnAbort.abort();
      this.turnAbort = null;
    }
    this.options.tts.stop();
  }

  private transitionToIdle(): void {
    this.phase = "idle";
    this.activeSentence = null;
    this.error = null;
    this.levels = [];
    this.emit();
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }
}
