import type { AgentTask } from "@spark/contracts/ipc";
import { View } from "react-native";
import { useCSSVariable } from "uniwind";
import { Check, Circle, X } from "@/shared/ui/icons";

export function AgentTaskMark({ task }: { task: AgentTask }) {
  const muted = String(useCSSVariable("--spark-text-grouped-secondary"));
  const accent = String(useCSSVariable("--spark-accent-text"));
  const success = String(useCSSVariable("--spark-success-text"));
  const danger = String(useCSSVariable("--spark-danger-text"));
  return (
    <View
      className="size-4 items-center justify-center"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {task.state === "running" ? (
        <View className="size-2 rounded-full" style={{ backgroundColor: accent }} />
      ) : task.state === "queued" || task.outcome === null ? (
        <Circle color={muted} size={14} />
      ) : task.outcome === "completed" ? (
        <Check color={success} size={16} />
      ) : (
        <X color={danger} size={16} />
      )}
    </View>
  );
}
