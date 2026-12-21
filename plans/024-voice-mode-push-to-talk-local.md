# Plan 024: First-Class Voice Mode (Push-to-Talk + Local STT/TTS)

> **State**: TODO
> **Priority**: P2 | **Size**: L | **Dependencies**: None

## Goal

Unify and expand existing voice/dictation plumbing into a full hands-free, interruptible voice conversation loop with global push-to-talk, streaming TTS replies, and optional local-first STT/TTS engines (Whisper / Kokoro).

## What exists today

| Capability | Where | Gap |
|---|---|---|
| Live voice & Gemini Live | `src/backend/agent/live-voice.ts`, `src/backend/agent/gemini-live-voice.ts`, `src/main/live-voice-choice.ts` | Tied to cloud live providers; no unified local STT/TTS loop. |
| Cloud speech & streaming | `src/main/voice-cloud-speech.ts`, `src/main/voice-cloud-stream.ts`, `src/main/voice-api-key-store.ts` | Needs seamless fallback and unified voice session state machine. |
| Voice models & preferences | `src/main/voice-model-service.ts`, `src/main/voice-preference-store.ts`, `src/main/voice-audio-preference-store.ts` | Can host downloadable local STT/TTS model lifecycle. |
| Selection speech & screen dictation | `src/main/selection-speech.ts`, `src/renderer/src/features/speech/`, `src/renderer/src/features/screen-ask/` | One-shot dictation/read-aloud, not a continuous interruptible turn loop. |

## Scope

### Included
- **Global Push-to-Talk & Hands-Free Mode**:
  - Configurable shortcut (hold-to-talk or tap-to-toggle) from anywhere, plus an in-chat mic button.
  - Optional VAD (voice activity detection) hands-free mode with configurable silence timeout.
- **Interruptible (Barge-In) Playback**:
  - Speaking or pressing the shortcut while the agent is reading aloud immediately stops TTS playback and starts recording the next utterance.
- **Local-First STT & TTS Engine Adapters**:
  - **STT**: optional local Whisper runtime managed via `voice-model-service.ts`, with cloud fallback.
  - **TTS**: optional local Kokoro runtime for fast natural streaming audio, with system/cloud fallback.
  - Model download manager UI showing size, download progress, active device (CPU/GPU), and delete button.
- **Streaming Sentence-Level TTS**:
  - Start synthesizing and playing the first complete sentence while the LLM is still streaming to keep perceived latency low.
- **Compact Voice Overlay / Dynamic Island State**:
  - Reuse `src/renderer/src/features/dynamic-island/` or a minimal floating waveform indicator showing *Listening*, *Transcribing*, *Thinking*, *Speaking*, and *Error*.

### Non-goals
- Custom wake-word neural network training in v1 (start with global hotkey / push-to-talk).
- Replacing existing Gemini Live or Google Meet audio pipelines.

## Design

1. **Voice Loop Controller (`src/main/voice-session-controller.ts` or `src/renderer/src/features/speech/`)**
   - Explicit finite state machine: `idle → listening → transcribing → thinking → speaking → idle` (with barge-in edge `speaking → listening`).
   - Pluggable `SttProvider` and `TtsProvider` interfaces bridging cloud (`voice-cloud-speech.ts`), live (`live-voice.ts`), and local engines.

2. **Local Model Management (`src/main/voice-model-service.ts`)**
   - Extend model manifest with Whisper (e.g., `base`/`small`) and Kokoro voice packs.
   - Run inference in a supervised child process/worker so crashes or high memory never take down the Electron main process.

3. **Sentence Chunking Streamer**
   - Buffer streamed assistant text deltas and flush on sentence boundaries (`.`, `?`, `!`, newline) to the TTS queue, dropping queued audio immediately on cancel/barge-in.

4. **Settings UI (`src/renderer/src/features/settings/`)**
   - Voice mode selector: *Off*, *Push-to-talk*, *Hands-free (VAD)*.
   - Provider pickers for STT and TTS (Local vs Cloud), voice preview button, mic/speaker device selectors, and shortcut binding.

## Verification Plan

- Unit tests for the voice state machine (including barge-in interruption and cancellation cleanup).
- Unit tests for sentence chunker edge cases (abbreviations, code blocks skipped from TTS, markdown stripping).
- Integration tests verifying local worker restart on crash and clean shutdown on app quit.
- Manual latency benchmark measuring time-to-first-audio in local and cloud modes.
