import { DEFAULT_PROMPT_SUGGESTIONS, type PromptSuggestionsSetting } from "@spark/contracts/ipc";
import { isBoolean, isDynamicRecord } from "@spark/contracts/runtime-values";
import { Effect } from "effect";
import { PreferenceStore } from "./preference-file";

type PromptSuggestionsPreferenceStore = PreferenceStore<PromptSuggestionsSetting>;

export function createPromptSuggestionsPreferenceStore(path: string): PromptSuggestionsPreferenceStore {
  return new PreferenceStore({
    path,
    defaultValue: DEFAULT_PROMPT_SUGGESTIONS,
    decode: (parsed) =>
      isDynamicRecord(parsed) && parsed.version === 1 && isBoolean(parsed.enabled) ? { enabled: parsed.enabled } : null,
  });
}

export type PromptSuggestionsControl = ReturnType<typeof promptSuggestionsControl>;

export function promptSuggestionsControl(store: PromptSuggestionsPreferenceStore) {
  return {
    get: () => store.get(),
    set: Effect.fn("PromptSuggestions.set")(function* (enabled: boolean) {
      return yield* store.set({ enabled });
    }),
  };
}
