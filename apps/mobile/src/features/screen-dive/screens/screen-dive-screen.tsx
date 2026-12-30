import {
  SCREEN_DIVE_MODES,
  type ScreenDiveMessage,
  type ScreenDiveMode,
  type ScreenDiveState,
} from "@spark/contracts/ipc";
import * as Crypto from "expo-crypto";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Typography } from "heroui-native";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";
import {
  useMobileWorkspaceActions,
  useMobileWorkspaceReader,
  useMobileWorkspaceSelector,
} from "@/features/workspace/context/mobile-workspace-context";
import { failureText } from "@/shared/lib/failure-text";
import { haptics } from "@/shared/lib/haptics";
import { isIOS } from "@/shared/lib/platform";
import { showConfirmSheet } from "@/shared/lib/state-feedback";
import { useAppActive } from "@/shared/lib/use-app-active";
import {
  ChevronLeft,
  CircleStop,
  ExternalLink,
  Eye,
  EyeOff,
  Layers,
  Mic,
  MicOff,
  Monitor,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  TriangleAlert,
} from "@/shared/ui/icons";
import {
  clearScreenDiveHistory,
  openScreenDiveStudio,
  readScreenDiveHistory,
  readScreenDiveState,
  resetScreenDiveEmergencyStop,
  sendScreenDivePrompt,
  setScreenDiveHud,
  setScreenDiveMode,
  setScreenDiveOverlay,
  setScreenDiveVoice,
  stopScreenDiveAssistant,
  triggerScreenDiveEmergencyStop,
} from "../model/screen-dive-api";

const logoSource = require("../assets/screen-dive-logo.png");

type MobileSdColors = {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  textPrimary: string;
  textMuted: string;
  textOnAccent: string;
  danger: string;
  dangerBg: string;
  dangerBorder: string;
  amber: string;
  amberBg: string;
  green: string;
};

function useScreenDiveColors(): MobileSdColors {
  const vars = useCSSVariable([
    "--spark-bg-canvas",
    "--spark-bg-surface",
    "--spark-bg-control",
    "--spark-border-strong",
    "--spark-accent",
    "--spark-accent-text",
    "--spark-accent-soft",
    "--spark-text-primary",
    "--spark-text-muted",
    "--spark-text-on-accent",
    "--spark-danger",
    "--spark-danger-soft",
    "--spark-danger-border",
    "--spark-warning",
    "--spark-warning-soft",
    "--spark-success",
  ]);
  return useMemo(
    () => ({
      bg: String(vars[0]),
      surface: String(vars[1]),
      surfaceAlt: String(vars[2]),
      border: String(vars[3]),
      accent: String(vars[4]),
      accentText: String(vars[5]),
      accentSoft: String(vars[6]),
      textPrimary: String(vars[7]),
      textMuted: String(vars[8]),
      textOnAccent: String(vars[9]),
      danger: String(vars[10]),
      dangerBg: String(vars[11]),
      dangerBorder: String(vars[12]),
      amber: String(vars[13]),
      amberBg: String(vars[14]),
      green: String(vars[15]),
    }),
    [vars],
  );
}

const POLL_INTERVAL_MS = 2_000;

const MODE_LABELS: Record<ScreenDiveMode, string> = {
  observe: "Observe",
  control: "Control",
  automate: "Automate",
};

const QUICK_COMMANDS = [
  "Show numbers on clickable items",
  "Take a screenshot and summarize this screen",
  "Arrange open windows side by side",
] as const;

function statusMeta(
  state: ScreenDiveState | null,
  connected: boolean,
  colors: MobileSdColors,
): { label: string; color: string } {
  if (!connected) return { label: "Offline", color: colors.textMuted };
  if (!state) return { label: "Connecting…", color: colors.textMuted };
  if (state.emergencyStopped) return { label: "EMERGENCY STOP", color: colors.danger };
  if (state.standaloneConflict) return { label: "Standalone open", color: colors.amber };
  if (!state.installed) return { label: "Not installed", color: colors.amber };
  if (state.assistantRunning) return { label: "Acting…", color: colors.accentText };
  if (state.voiceActive) return { label: "Listening", color: colors.green };
  if (state.starting) return { label: "Starting…", color: colors.amber };
  if (state.running) return { label: "Ready", color: colors.green };
  return { label: "Standby", color: colors.textMuted };
}

function mergeMessages(remote: ScreenDiveMessage[], optimistic: ScreenDiveMessage[]): ScreenDiveMessage[] {
  const seen = new Set(remote.map((item) => item.id));
  const merged = [...remote];
  for (const item of optimistic) {
    if (!seen.has(item.id)) merged.push(item);
  }
  return merged;
}

export function ScreenDiveScreen() {
  const colors = useScreenDiveColors();
  const {
    bg: BG_NAVY,
    surface: SURFACE,
    surfaceAlt: SURFACE_ALT,
    border: BORDER,
    accent: CYAN,
    accentSoft: CYAN_SOFT,
    textPrimary: TEXT_PRIMARY,
    textMuted: TEXT_MUTED,
    textOnAccent: TEXT_ON_ACCENT,
    danger: DANGER,
    dangerBg: DANGER_BG,
    dangerBorder: DANGER_BORDER,
    amber: AMBER,
    amberBg: AMBER_BG,
    green: GREEN,
  } = colors;
  const insets = useSafeAreaInsets();
  const appActive = useAppActive();
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  const server = useMobileWorkspaceSelector((workspace) => workspace.servers.find((item) => item.id === serverId));
  const { remoteDesktopConnection } = useMobileWorkspaceActions();
  const readWorkspace = useMobileWorkspaceReader();

  const isPrivileged = server?.role === "owner" || server?.role === "admin";
  const supported = useMobileWorkspaceSelector((workspace) =>
    serverId ? workspace.canControlScreenDive(serverId) : false,
  );

  const [state, setState] = useState<ScreenDiveState | null>(null);
  const [messages, setMessages] = useState<ScreenDiveMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(true);

  const scrollRef = useRef<ScrollViewInstance>(null);
  const optimisticRef = useRef<ScreenDiveMessage[]>([]);
  const pollGenerationRef = useRef(0);
  const lastMessageCountRef = useRef(0);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
      };
    }, []),
  );

  const connection = useMemo(
    () => (serverId ? remoteDesktopConnection(serverId) : null),
    [remoteDesktopConnection, serverId],
  );

  const syncFromHost = useCallback(
    async (mode: "initial" | "poll" | "refresh") => {
      if (!serverId || !isPrivileged || !readWorkspace().canControlScreenDive(serverId)) {
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const conn = remoteDesktopConnection(serverId);
      if (!conn) {
        if (mode !== "poll") setError("Host is offline. Reconnect to control ScreenDive.");
        setLoading(false);
        setRefreshing(false);
        return;
      }
      const gen = ++pollGenerationRef.current;
      if (mode === "refresh") setRefreshing(true);
      try {
        const [nextState, nextHistory] = await Promise.all([
          readScreenDiveState(conn),
          readScreenDiveHistory(conn),
        ]);
        if (gen !== pollGenerationRef.current) return;
        setState(nextState);
        setMessages(mergeMessages(nextHistory, optimisticRef.current));
        if (mode !== "poll") setError(null);
      } catch (err) {
        if (gen !== pollGenerationRef.current) return;
        if (mode !== "poll") setError(failureText(err) ?? "Could not reach ScreenDive on the host.");
      } finally {
        if (gen === pollGenerationRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isPrivileged, readWorkspace, remoteDesktopConnection, serverId],
  );

  useEffect(() => {
    void syncFromHost("initial");
  }, [syncFromHost]);

  useEffect(() => {
    if (!focused || !appActive || !isPrivileged || !supported) return;
    const timer = setInterval(() => {
      void syncFromHost("poll");
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [appActive, focused, isPrivileged, supported, syncFromHost]);

  useEffect(() => {
    if (messages.length > lastMessageCountRef.current) {
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    }
    lastMessageCountRef.current = messages.length;
  }, [messages.length]);

  const runAction = useCallback(
    async (label: string, action: (conn: NonNullable<typeof connection>) => Promise<ScreenDiveState>) => {
      if (!serverId) return;
      const conn = remoteDesktopConnection(serverId);
      if (!conn) {
        setError("Host is offline. Reconnect to control ScreenDive.");
        return;
      }
      setActionBusy(label);
      setError(null);
      try {
        const nextState = await action(conn);
        setState(nextState);
        void haptics.selection();
      } catch (err) {
        setError(failureText(err) ?? `ScreenDive action '${label}' failed.`);
      } finally {
        setActionBusy(null);
      }
    },
    [remoteDesktopConnection, serverId],
  );

  const handleSend = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? draft).trim();
      if (!text || promptBusy || !serverId) return;
      if (state?.emergencyStopped) {
        setError("Reset emergency stop before sending commands.");
        return;
      }
      const conn = remoteDesktopConnection(serverId);
      if (!conn) {
        setError("Host is offline. Reconnect to send commands.");
        return;
      }

      const optimisticId = `local-${Crypto.randomUUID()}`;
      const optimistic: ScreenDiveMessage = {
        id: optimisticId,
        role: "user",
        text,
        timestamp: new Date().toISOString(),
        mode: state?.mode ?? "observe",
      };
      optimisticRef.current = [...optimisticRef.current, optimistic];
      setMessages((current) => [...current, optimistic]);
      if (overridePrompt === undefined) setDraft("");
      setPromptBusy(true);
      setError(null);
      void haptics.impact("soft");

      try {
        const reply = await sendScreenDivePrompt(conn, text, true);
        optimisticRef.current = optimisticRef.current.filter((item) => item.id !== optimisticId);
        const [nextState, nextHistory] = await Promise.all([
          readScreenDiveState(conn).catch(() => null),
          readScreenDiveHistory(conn).catch(() => null),
        ]);
        if (nextState) setState(nextState);
        if (nextHistory) {
          setMessages(mergeMessages(nextHistory, optimisticRef.current));
        } else {
          setMessages((current) => (current.some((item) => item.id === reply.id) ? current : [...current, reply]));
        }
        void haptics.notification("success");
      } catch (err) {
        optimisticRef.current = optimisticRef.current.filter((item) => item.id !== optimisticId);
        setMessages((current) => current.filter((item) => item.id !== optimisticId));
        if (overridePrompt === undefined) setDraft(text);
        setError(failureText(err) ?? "Could not send instruction to ScreenDive.");
      } finally {
        setPromptBusy(false);
      }
    },
    [draft, promptBusy, remoteDesktopConnection, serverId, state?.emergencyStopped, state?.mode],
  );

  const handleClearHistory = useCallback(() => {
    if (!serverId) return;
    showConfirmSheet("Clear ScreenDive history?", "This clears the current ScreenDive conversation on the host.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: () => {
          const conn = remoteDesktopConnection(serverId);
          if (!conn) {
            setError("Host is offline.");
            return;
          }
          setActionBusy("clear");
          clearScreenDiveHistory(conn)
            .then(() => {
              optimisticRef.current = [];
              setMessages([]);
              setError(null);
            })
            .catch((err) => setError(failureText(err) ?? "Could not clear history."))
            .finally(() => setActionBusy(null));
        },
      },
    ]);
  }, [remoteDesktopConnection, serverId]);

  const status = statusMeta(state, connection !== null, colors);
  const controlsDisabled =
    actionBusy !== null || !state || !state.installed || state.standaloneConflict || connection === null;
  const sendDisabled =
    promptBusy ||
    !draft.trim() ||
    !state ||
    !state.installed ||
    state.standaloneConflict ||
    state.emergencyStopped ||
    connection === null;

  const headerBack = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={10}
      onPress={() => router.back()}
      style={({ pressed }) => ({
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: SURFACE_ALT,
        borderWidth: 1,
        borderColor: BORDER,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <ChevronLeft color={TEXT_PRIMARY} size={20} />
    </Pressable>
  );

  const renderGuard = (title: string, body: string, showRetry = false) => (
    <View style={{ flex: 1, backgroundColor: BG_NAVY, paddingTop: insets.top + 16, paddingHorizontal: 20 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 32 }}>
        {headerBack}
        <Typography.Heading style={{ color: TEXT_PRIMARY, fontSize: 18, fontWeight: "700" }}>
          ScreenDive
        </Typography.Heading>
      </View>
      <View
        style={{
          backgroundColor: SURFACE,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: BORDER,
          padding: 20,
          alignItems: "center",
          gap: 12,
        }}
      >
        <Image source={logoSource} style={{ width: 52, height: 52, borderRadius: 14 }} />
        <Typography.Heading style={{ color: TEXT_PRIMARY, fontSize: 18, fontWeight: "700", textAlign: "center" }}>
          {title}
        </Typography.Heading>
        <Typography.Paragraph style={{ color: TEXT_MUTED, fontSize: 14, textAlign: "center", lineHeight: 20 }}>
          {body}
        </Typography.Paragraph>
        {showRetry ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void syncFromHost("refresh")}
            style={({ pressed }) => ({
              marginTop: 6,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: CYAN_SOFT,
              borderWidth: 1,
              borderColor: CYAN,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <RefreshCw color={CYAN} size={16} />
            <Typography.Paragraph style={{ color: CYAN, fontWeight: "600" }}>Retry</Typography.Paragraph>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  if (!serverId || !server) {
    return renderGuard("Server not found", "Select a connected SPARK host to control ScreenDive.");
  }
  if (!isPrivileged) {
    return renderGuard(
      "Owner or admin only",
      "ScreenDive is strictly user-only. Only the server owner or an admin can control it remotely.",
    );
  }
  if (!supported) {
    return renderGuard(
      "Not available on this host",
      "This SPARK host does not advertise ScreenDive remote control yet. Update or restart the host and try again.",
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={isIOS ? "padding" : "height"}
      style={{ flex: 1, backgroundColor: BG_NAVY }}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <View
        style={{
          paddingTop: Math.max(insets.top, 12),
          paddingHorizontal: 16,
          paddingBottom: 10,
          borderBottomWidth: 1,
          borderBottomColor: BORDER,
          backgroundColor: BG_NAVY,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
            {headerBack}
            <Image source={logoSource} style={{ width: 34, height: 34, borderRadius: 10 }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Typography.Heading
                  numberOfLines={1}
                  style={{ color: TEXT_PRIMARY, fontSize: 17, fontWeight: "700" }}
                >
                  ScreenDive
                </Typography.Heading>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                    borderRadius: 999,
                    backgroundColor: CYAN_SOFT,
                    borderWidth: 1,
                    borderColor: BORDER,
                  }}
                >
                  <ShieldCheck color={CYAN} size={11} />
                  <Typography.Paragraph style={{ color: CYAN, fontSize: 10, fontWeight: "700" }}>
                    User only
                  </Typography.Paragraph>
                </View>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 1 }}>
                <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: status.color }} />
                <Typography.Paragraph numberOfLines={1} style={{ color: TEXT_MUTED, fontSize: 12 }}>
                  {status.label} · {server.name}
                </Typography.Paragraph>
              </View>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear history"
            disabled={messages.length === 0 || actionBusy !== null}
            onPress={handleClearHistory}
            style={({ pressed }) => ({
              width: 36,
              height: 36,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: SURFACE,
              borderWidth: 1,
              borderColor: BORDER,
              opacity: messages.length === 0 || actionBusy !== null ? 0.4 : pressed ? 0.65 : 1,
            })}
          >
            <Trash2 color={TEXT_MUTED} size={16} />
          </Pressable>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 18 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={CYAN}
            colors={[CYAN]}
            onRefresh={() => void syncFromHost("refresh")}
          />
        }
      >
        {loading && !state ? (
          <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 48, gap: 10 }}>
            <ActivityIndicator color={CYAN} />
            <Typography.Paragraph style={{ color: TEXT_MUTED, fontSize: 13 }}>
              Connecting to ScreenDive…
            </Typography.Paragraph>
          </View>
        ) : null}

        {error ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: DANGER_BG,
              borderColor: DANGER_BORDER,
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <TriangleAlert color={DANGER} size={16} />
            <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 13, flex: 1 }}>
              {error}
            </Typography.Paragraph>
          </View>
        ) : null}

        {state?.emergencyStopped ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              backgroundColor: DANGER_BG,
              borderColor: DANGER,
              borderWidth: 1,
              borderRadius: 14,
              padding: 12,
            }}
          >
            <View style={{ flex: 1 }}>
              <Typography.Paragraph style={{ color: DANGER, fontWeight: "700", fontSize: 13 }}>
                Emergency stop active
              </Typography.Paragraph>
              <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 12, marginTop: 2 }}>
                All computer actions and voice capture are halted on the host.
              </Typography.Paragraph>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={actionBusy !== null}
              onPress={() => void runAction("reset", (conn) => resetScreenDiveEmergencyStop(conn))}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 10,
                backgroundColor: DANGER,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <RotateCcw color="#ffffff" size={14} />
              <Typography.Paragraph style={{ color: "#ffffff", fontWeight: "700", fontSize: 12 }}>
                Reset
              </Typography.Paragraph>
            </Pressable>
          </View>
        ) : null}

        {state?.standaloneConflict ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: AMBER_BG,
              borderColor: AMBER,
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <TriangleAlert color={AMBER} size={16} />
            <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 12, flex: 1 }}>
              Screen Dive is open standalone on the host. Close it there to enable remote control in SPARK.
            </Typography.Paragraph>
          </View>
        ) : null}

        {state && !state.installed ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              backgroundColor: AMBER_BG,
              borderColor: AMBER,
              borderWidth: 1,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <TriangleAlert color={AMBER} size={16} />
            <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 12, flex: 1 }}>
              {state.error ?? "ScreenDive runtime is not installed on the host."}
            </Typography.Paragraph>
          </View>
        ) : null}

        {state ? (
          <View
            style={{
              backgroundColor: SURFACE,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: BORDER,
              padding: 12,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <InfoChip
                colors={colors}
                icon={<Monitor color={CYAN} size={12} />}
                label={`${state.settings.ai.provider} · ${state.settings.ai.model || "default"}`}
              />
              {state.ocrAvailable ? (
                <InfoChip colors={colors} label={`OCR ${state.ocrLanguage || "ready"}`} />
              ) : null}
              {state.activeWindowTitle ? (
                <InfoChip colors={colors} label={state.activeWindowTitle} />
              ) : null}
            </View>

            <View style={{ flexDirection: "row", gap: 6 }}>
              {SCREEN_DIVE_MODES.map((mode) => {
                const active = state.mode === mode;
                return (
                  <Pressable
                    key={mode}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    disabled={controlsDisabled || state.emergencyStopped}
                    onPress={() => void runAction(`mode:${mode}`, (conn) => setScreenDiveMode(conn, mode))}
                    style={({ pressed }) => ({
                      flex: 1,
                      paddingVertical: 9,
                      borderRadius: 11,
                      alignItems: "center",
                      backgroundColor: active ? CYAN_SOFT : SURFACE_ALT,
                      borderWidth: 1,
                      borderColor: active ? CYAN : BORDER,
                      opacity: controlsDisabled || state.emergencyStopped ? 0.45 : pressed ? 0.72 : 1,
                    })}
                  >
                    <Typography.Paragraph
                      style={{
                        color: active ? CYAN : TEXT_MUTED,
                        fontWeight: active ? "700" : "500",
                        fontSize: 13,
                      }}
                    >
                      {MODE_LABELS[mode]}
                    </Typography.Paragraph>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <ActionPill
                colors={colors}
                icon={state.overlayVisible ? <Eye color={CYAN} size={15} /> : <EyeOff color={TEXT_MUTED} size={15} />}
                label="Overlay"
                active={state.overlayVisible}
                disabled={controlsDisabled || state.emergencyStopped}
                onPress={() =>
                  void runAction("overlay", (conn) => setScreenDiveOverlay(conn, !state.overlayVisible))
                }
              />
              <ActionPill
                colors={colors}
                icon={<Layers color={state.hudVisible ? CYAN : TEXT_MUTED} size={15} />}
                label="HUD"
                active={state.hudVisible}
                disabled={controlsDisabled || state.emergencyStopped}
                onPress={() => void runAction("hud", (conn) => setScreenDiveHud(conn, !state.hudVisible))}
              />
              <ActionPill
                colors={colors}
                icon={state.voiceActive ? <Mic color={GREEN} size={15} /> : <MicOff color={TEXT_MUTED} size={15} />}
                label="Host Mic"
                active={state.voiceActive}
                activeColor={GREEN}
                disabled={controlsDisabled || state.emergencyStopped}
                onPress={() => void runAction("voice", (conn) => setScreenDiveVoice(conn, !state.voiceActive))}
              />
              <ActionPill
                colors={colors}
                icon={<ExternalLink color={TEXT_MUTED} size={15} />}
                label="Open Studio"
                active={state.windowVisible}
                disabled={controlsDisabled}
                onPress={() => void runAction("studio", (conn) => openScreenDiveStudio(conn))}
              />
              <ActionPill
                colors={colors}
                icon={<CircleStop color={DANGER} size={15} />}
                label={state.emergencyStopped ? "Stopped" : "E-Stop"}
                active={state.emergencyStopped}
                activeColor={DANGER}
                disabled={actionBusy !== null || connection === null}
                onPress={() =>
                  void runAction("emergency-stop", (conn) =>
                    state.emergencyStopped
                      ? resetScreenDiveEmergencyStop(conn)
                      : triggerScreenDiveEmergencyStop(conn),
                  )
                }
              />
            </View>
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {QUICK_COMMANDS.map((cmd) => (
              <Pressable
                key={cmd}
                accessibilityRole="button"
                disabled={promptBusy || !state?.installed || state.standaloneConflict || state.emergencyStopped}
                onPress={() => void handleSend(cmd)}
                style={({ pressed }) => ({
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 999,
                  backgroundColor: SURFACE,
                  borderWidth: 1,
                  borderColor: BORDER,
                  opacity:
                    promptBusy || !state?.installed || state.standaloneConflict || state.emergencyStopped
                      ? 0.45
                      : pressed
                        ? 0.7
                        : 1,
                })}
              >
                <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 12 }}>{cmd}</Typography.Paragraph>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <View style={{ gap: 8, minHeight: 160 }}>
          {messages.length === 0 && !loading ? (
            <View
              style={{
                backgroundColor: SURFACE,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: BORDER,
                padding: 18,
                alignItems: "center",
                gap: 6,
              }}
            >
              <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontWeight: "600", fontSize: 14 }}>
                Ready for your instruction
              </Typography.Paragraph>
              <Typography.Paragraph style={{ color: TEXT_MUTED, fontSize: 12, textAlign: "center", lineHeight: 18 }}>
                Instructions run strictly inside your user-only ScreenDive session on {server.name}. Agents and bots
                cannot access it.
              </Typography.Paragraph>
            </View>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === "user" || msg.role === "redirect";
              return (
                <View
                  key={msg.id}
                  style={{
                    alignSelf: isUser ? "flex-end" : "flex-start",
                    maxWidth: "88%",
                    backgroundColor: isUser ? CYAN_SOFT : SURFACE,
                    borderWidth: 1,
                    borderColor: isUser ? CYAN : BORDER,
                    borderRadius: 16,
                    paddingHorizontal: 13,
                    paddingVertical: 10,
                    gap: 4,
                  }}
                >
                  <Typography.Paragraph style={{ color: isUser ? CYAN : TEXT_MUTED, fontSize: 10, fontWeight: "700" }}>
                    {msg.role === "redirect"
                      ? "REDIRECT"
                      : isUser
                        ? "YOU"
                        : msg.role === "system"
                          ? "SYSTEM"
                          : "SCREENDIVE"}
                  </Typography.Paragraph>
                  <Typography.Paragraph style={{ color: TEXT_PRIMARY, fontSize: 14, lineHeight: 20 }}>
                    {msg.text}
                  </Typography.Paragraph>
                </View>
              );
            })
          )}
          {state?.assistantRunning || promptBusy ? (
            <View
              style={{
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 12,
                backgroundColor: SURFACE,
                borderWidth: 1,
                borderColor: BORDER,
              }}
            >
              <ActivityIndicator size="small" color={CYAN} />
              <Typography.Paragraph style={{ color: TEXT_MUTED, fontSize: 12 }}>
                ScreenDive is working…
              </Typography.Paragraph>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 12,
          paddingTop: 10,
          paddingBottom: Math.max(insets.bottom, 10),
          borderTopWidth: 1,
          borderTopColor: BORDER,
          backgroundColor: BG_NAVY,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 8,
        }}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Tell ScreenDive what to do…"
          placeholderTextColor={TEXT_MUTED}
          multiline
          maxLength={16_000}
          style={{
            flex: 1,
            minHeight: 42,
            maxHeight: 112,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: BORDER,
            backgroundColor: SURFACE,
            color: TEXT_PRIMARY,
            paddingHorizontal: 13,
            paddingVertical: 10,
            fontSize: 14,
          }}
        />
        {state?.assistantRunning || promptBusy ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop ScreenDive"
            onPress={() => void runAction("stop", (conn) => stopScreenDiveAssistant(conn))}
            style={({ pressed }) => ({
              width: 42,
              height: 42,
              borderRadius: 14,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: DANGER_BG,
              borderWidth: 1,
              borderColor: DANGER,
              opacity: pressed ? 0.72 : 1,
            })}
          >
            <Square color={DANGER} size={17} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send instruction"
            disabled={sendDisabled}
            onPress={() => void handleSend()}
            style={({ pressed }) => ({
              width: 42,
              height: 42,
              borderRadius: 14,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: sendDisabled ? SURFACE_ALT : CYAN,
              opacity: sendDisabled ? 0.45 : pressed ? 0.75 : 1,
            })}
          >
            <Send color={sendDisabled ? TEXT_MUTED : TEXT_ON_ACCENT} size={17} />
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function InfoChip({ colors, icon, label }: { colors: MobileSdColors; icon?: ReactNode; label: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: colors.surfaceAlt,
        borderWidth: 1,
        borderColor: colors.border,
        maxWidth: "100%",
      }}
    >
      {icon}
      <Typography.Paragraph numberOfLines={1} style={{ color: colors.textMuted, fontSize: 11 }}>
        {label}
      </Typography.Paragraph>
    </View>
  );
}

function ActionPill({
  colors,
  icon,
  label,
  active,
  activeColor,
  disabled,
  onPress,
}: {
  colors: MobileSdColors;
  icon: ReactNode;
  label: string;
  active: boolean;
  activeColor?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const resolvedActiveColor = activeColor ?? colors.accentText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 8,
        borderRadius: 11,
        backgroundColor: active ? colors.accentSoft : colors.surfaceAlt,
        borderWidth: 1,
        borderColor: active ? resolvedActiveColor : colors.border,
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
      })}
    >
      {icon}
      <Typography.Paragraph
        style={{
          color: active ? resolvedActiveColor : colors.textPrimary,
          fontSize: 12,
          fontWeight: active ? "700" : "500",
        }}
      >
        {label}
      </Typography.Paragraph>
    </Pressable>
  );
}
