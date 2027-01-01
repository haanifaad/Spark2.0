import type { ProjectGuardrailPreset, ProjectTurboGrant } from "@spark/contracts/ipc-projects";
import { For, Show } from "solid-js";

export interface LocalPermissionsPickerProps {
  value: ProjectGuardrailPreset;
  onChange: (value: ProjectGuardrailPreset) => void;
  globalDefault?: ProjectGuardrailPreset;
  compact?: boolean;
  turboGrant?: ProjectTurboGrant | null;
  onGrantTemporaryTurbo?: (minutes: number) => void;
  onRevokeTurbo?: () => void;
}

interface PermissionOption {
  value: ProjectGuardrailPreset;
  label: string;
  description: string;
  icon: "lock" | "shield" | "shield-alert";
}

const LOCAL_PERMISSION_OPTIONS: readonly PermissionOption[] = [
  {
    value: "workspace-safe",
    label: "Request Review",
    description: "Run commands in sandbox; ask before sensitive operations.",
    icon: "lock",
  },
  {
    value: "inherit",
    label: "Auto",
    description: "Automatically decide if commands run.",
    icon: "shield",
  },
  {
    value: "full-power",
    label: "Turbo",
    description: "Run all commands without restrictions.",
    icon: "shield-alert",
  },
];

function formatRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function PermissionIcon(props: { kind: PermissionOption["icon"] }) {
  return (
    <Show
      when={props.kind === "lock"}
      fallback={
        <Show
          when={props.kind === "shield"}
          fallback={
            <svg
              viewBox="0 0 20 20"
              class="h-[18px] w-[18px] shrink-0 text-[#e5e7eb]"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              aria-hidden="true"
            >
              <path
                d="M10 2.5 4 5v4.8c0 3.7 2.6 6.8 6 7.7 3.4-.9 6-4 6-7.7V5l-6-2.5Z"
                stroke-linejoin="round"
              />
              <path d="M10 7.2v3.6" stroke-linecap="round" />
              <circle cx="10" cy="13.2" r="0.6" fill="currentColor" stroke="none" />
            </svg>
          }
        >
          <svg
            viewBox="0 0 20 20"
            class="h-[18px] w-[18px] shrink-0 text-[#cbd5e1]"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            aria-hidden="true"
          >
            <path
              d="M10 2.5 4 5v4.8c0 3.7 2.6 6.8 6 7.7 3.4-.9 6-4 6-7.7V5l-6-2.5Z"
              stroke-linejoin="round"
            />
          </svg>
        </Show>
      }
    >
      <svg
        viewBox="0 0 20 20"
        class="h-[18px] w-[18px] shrink-0 text-[#e5e7eb]"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <rect x="4.5" y="9" width="11" height="8" rx="1.8" />
        <path d="M7 9V6.5a3 3 0 0 1 6 0V9" stroke-linecap="round" />
        <circle cx="10" cy="13" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    </Show>
  );
}

export function LocalPermissionsPicker(props: LocalPermissionsPickerProps) {
  const fromSettingsValue = () => props.globalDefault ?? "full-power";
  const isSelected = (optionValue: ProjectGuardrailPreset) =>
    props.value === optionValue || (optionValue === "workspace-safe" && props.value === "read-only");

  return (
    <div
      class="w-full overflow-hidden rounded-xl border border-white/10 bg-[#17191e] p-1.5"
      role="radiogroup"
      aria-label="Local Permissions"
    >
      <div class="flex items-center justify-between px-2.5 pb-1.5 pt-1">
        <span class="text-[12px] font-medium text-[#9ca3af]">Local Permissions</span>
        <Show when={props.turboGrant?.active ? props.turboGrant : undefined}>
          {(grant) => (
            <div class="flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-medium text-amber-200">
              <span>Turbo {formatRemaining(grant().remainingSeconds)} left</span>
              <Show when={props.onRevokeTurbo}>
                <button
                  type="button"
                  onClick={() => props.onRevokeTurbo?.()}
                  class="rounded px-1 hover:bg-amber-500/25"
                >
                  Revert
                </button>
              </Show>
            </div>
          )}
        </Show>
      </div>
      <div class="flex flex-col gap-0.5">
        <For each={LOCAL_PERMISSION_OPTIONS}>
          {(option) => {
            const selected = () => isSelected(option.value);
            const showFromSettings = () => option.value === fromSettingsValue();
            return (
              <button
                type="button"
                role="radio"
                aria-checked={selected() ? "true" : "false"}
                onClick={() => props.onChange(option.value)}
                class={[
                  "flex w-full items-center gap-3 rounded-lg px-2.5 text-left transition-colors",
                  props.compact ? "py-2" : "py-2.5",
                  selected() ? "bg-[#262930]" : "hover:bg-white/6",
                ].join(" ")}
              >
                <PermissionIcon kind={option.icon} />
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="text-[13.5px] font-semibold text-white">{option.label}</span>
                    <Show when={showFromSettings()}>
                      <span
                        title="Inherited from your global SPARK settings"
                        class="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-[#d1d5db]"
                      >
                        <span>From settings</span>
                        <svg
                          viewBox="0 0 16 16"
                          class="h-3 w-3 opacity-80"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.4"
                          aria-hidden="true"
                        >
                          <circle cx="8" cy="8" r="6" />
                          <path d="M8 7.2v3.6" stroke-linecap="round" />
                          <circle cx="8" cy="4.9" r="0.6" fill="currentColor" stroke="none" />
                        </svg>
                      </span>
                    </Show>
                  </div>
                  <div class="mt-0.5 text-[12px] leading-snug text-[#9ca3af]">{option.description}</div>
                </div>
                <Show when={selected()}>
                  <svg
                    viewBox="0 0 16 16"
                    class="h-4 w-4 shrink-0 text-[#e5e7eb]"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    aria-hidden="true"
                  >
                    <path d="M3.2 8.4 6.5 11.7 12.8 4.8" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </Show>
              </button>
            );
          }}
        </For>
      </div>
      <Show when={props.onGrantTemporaryTurbo}>
        <div class="mt-1.5 flex items-center justify-between border-t border-white/8 px-2.5 pb-1 pt-2">
          <span class="text-[11px] text-[#9ca3af]">Temporary Turbo (auto-reverts)</span>
          <div class="flex items-center gap-1">
            <For each={[15, 30, 60]}>
              {(mins) => (
                <button
                  type="button"
                  onClick={() => props.onGrantTemporaryTurbo?.(mins)}
                  class="rounded-md bg-white/8 px-2 py-0.5 text-[11px] font-medium text-[#d1d5db] transition-colors hover:bg-amber-500/20 hover:text-amber-200"
                >
                  {mins === 60 ? "1h" : `${mins}m`}
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
    </div>
  );
}
