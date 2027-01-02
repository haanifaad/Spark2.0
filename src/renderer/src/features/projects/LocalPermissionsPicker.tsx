import type { ProjectGuardrailPreset, ProjectTurboGrant } from "@spark/contracts/ipc-projects";
import { For, Show } from "solid-js";
import "./projects.css";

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
              class="h-[18px] w-[18px] shrink-0"
              style={{ color: "var(--spark-text-primary)" }}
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
            class="h-[18px] w-[18px] shrink-0"
            style={{ color: "var(--spark-text-secondary)" }}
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
        class="h-[18px] w-[18px] shrink-0"
        style={{ color: "var(--spark-text-primary)" }}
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
    <div class="proj-perm-box" role="radiogroup" aria-label="Local Permissions">
      <div class="flex items-center justify-between px-2.5 pb-1.5 pt-1">
        <span class="text-[12.5px] font-medium" style={{ color: "var(--spark-text-muted)" }}>
          Local Permissions
        </span>
        <Show when={props.turboGrant?.active ? props.turboGrant : undefined}>
          {(grant) => (
            <div class="proj-badge proj-badge-warn flex items-center gap-1.5">
              <span>Turbo {formatRemaining(grant().remainingSeconds)} left</span>
              <Show when={props.onRevokeTurbo}>
                <button
                  type="button"
                  onClick={() => props.onRevokeTurbo?.()}
                  class="proj-btn proj-btn-warn proj-btn-sm"
                  style={{ padding: "1px 6px", "font-size": "11px" }}
                >
                  Revert
                </button>
              </Show>
            </div>
          )}
        </Show>
      </div>
      <div class="flex flex-col gap-1">
        <For each={LOCAL_PERMISSION_OPTIONS}>
          {(option) => {
            const selected = () => isSelected(option.value);
            const showFromSettings = () => option.value === fromSettingsValue();
            return (
              <button
                type="button"
                role="radio"
                aria-checked={selected() ? "true" : "false"}
                data-selected={selected() ? "true" : "false"}
                onClick={() => props.onChange(option.value)}
                class="proj-perm-opt"
                style={{ padding: props.compact ? "8px 10px" : "11px 12px" }}
              >
                <PermissionIcon kind={option.icon} />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-[13.5px] font-semibold" style={{ color: "var(--spark-text-primary)" }}>
                      {option.label}
                    </span>
                    <Show when={showFromSettings()}>
                      <span
                        title="Inherited from your global SPARK settings"
                        class="proj-badge inline-flex items-center gap-1"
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
                  <div class="mt-0.5 text-[12.5px] leading-snug" style={{ color: "var(--spark-text-muted)" }}>
                    {option.description}
                  </div>
                </div>
                <Show when={selected()}>
                  <svg
                    viewBox="0 0 16 16"
                    class="h-4 w-4 shrink-0"
                    style={{ color: "var(--spark-text-primary)" }}
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.9"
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
        <div
          class="mt-2 flex items-center justify-between gap-2 px-2.5 pb-1 pt-2"
          style={{ "border-top": "1px solid var(--spark-border)" }}
        >
          <span class="text-[12px]" style={{ color: "var(--spark-text-muted)" }}>
            Temporary Turbo (auto-reverts)
          </span>
          <div class="flex items-center gap-1.5">
            <For each={[15, 30, 60]}>
              {(mins) => (
                <button
                  type="button"
                  onClick={() => props.onGrantTemporaryTurbo?.(mins)}
                  class="proj-btn proj-btn-sm"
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
