export type ExtraTtsProviderId = "cartesia" | "fish" | "chatterbox";

export interface ExtraTtsRequest {
  provider: ExtraTtsProviderId;
  text: string;
  apiKey?: string;
  voiceId?: string;
  baseUrl?: string;
}

export interface ExtraTtsAudio {
  mimeType: string;
  audio: Uint8Array;
}

export async function synthesizeExtraTts(
  req: ExtraTtsRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<ExtraTtsAudio> {
  if (req.provider === "cartesia") {
    if (!req.apiKey?.trim()) throw new Error("Cartesia API key is required.");
    const res = await fetchImpl("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        "X-API-Key": req.apiKey,
        "Cartesia-Version": "2024-11-13",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model_id: "sonic-2",
        transcript: req.text,
        voice: { mode: "id", id: req.voiceId || "a0e99841-438c-4a64-b679-ae501e7d6091" },
        output_format: { container: "mp3", bit_rate: 128000, sample_rate: 44100 },
      }),
    });
    if (!res.ok) throw new Error(`Cartesia TTS failed (${res.status}).`);
    return { mimeType: "audio/mpeg", audio: new Uint8Array(await res.arrayBuffer()) };
  }

  if (req.provider === "fish") {
    if (!req.apiKey?.trim()) throw new Error("Fish Audio API key is required.");
    const res = await fetchImpl("https://api.fish.audio/v1/tts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${req.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: req.text,
        reference_id: req.voiceId || undefined,
        format: "mp3",
      }),
    });
    if (!res.ok) throw new Error(`Fish Audio TTS failed (${res.status}).`);
    return { mimeType: "audio/mpeg", audio: new Uint8Array(await res.arrayBuffer()) };
  }

  // Local Chatterbox server (loopback HTTP only)
  const base = (req.baseUrl || "http://127.0.0.1:8004").replace(/\/+$/, "");
  const parsed = new URL(base);
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost" && parsed.hostname !== "::1") {
    throw new Error("Local Chatterbox TTS endpoint must be loopback.");
  }
  const res = await fetchImpl(`${base}/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: req.text, voice: req.voiceId || "default" }),
  });
  if (!res.ok) throw new Error(`Chatterbox TTS failed (${res.status}).`);
  return { mimeType: "audio/wav", audio: new Uint8Array(await res.arrayBuffer()) };
}

export function selectLightModelForSuggestions(
  driverKind: string,
  availableModelIds: readonly string[],
): string | null {
  const usable = availableModelIds.filter((id) => !id.startsWith("local:") && !id.startsWith("custom:"));
  const match = (re: RegExp) => usable.find((id) => re.test(id)) ?? null;
  switch (driverKind) {
    case "claudeAgent":
      return match(/(?:^|[-_./])haiku(?:$|[-_.])/i);
    case "codex":
      return match(/(?:^|[-.])(?:mini|nano)(?:$|[-.])/i);
    case "antigravityAgent":
      return match(/(?:^|[-_./])flash-lite(?:$|[-_.])/i) ?? match(/(?:^|[-_./])flash(?:$|[-_.])/i);
    case "grok":
    case "grokBuild":
      return match(/(?:^|[-_./])(?:mini|fast)(?:$|[-_.])/i);
    default:
      return null;
  }
}
