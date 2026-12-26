import {
  isNewerMobileVersion,
  MOBILE_CHANGELOG_PATH,
  type MobileReleaseNotes,
  parseMobileReleaseNotes,
} from "@spark/contracts/mobile-features";
import { isDynamicRecord, isString } from "@spark/contracts/runtime-values";
import { useQuery } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import * as Updates from "expo-updates";
import { useEffect } from "react";
import { AppState, Linking } from "react-native";
import { create } from "zustand";
import { useMobileSession } from "@/features/auth/context/mobile-session-context";
import { storedFields } from "@/features/settings/model/stored-fields";
import { supportLog } from "@/features/support/model/support-log";
import { reloadAppOnce } from "@/shared/lib/app-reload";
import { devLatestAppVersion } from "@/shared/lib/dev-feature-overrides";
import { currentAppVersion, useLatestAppVersion, useMobileFeaturesRefresh } from "@/shared/lib/mobile-features";
import { isIOS } from "@/shared/lib/platform";

export type AppUpdate =
  | { kind: "ready"; id: string; updateId: string | null }
  | { kind: "store"; id: string; version: string };

const SPARK_RELEASES_URL = "https://github.com/haanifaad/Spark2.0/releases/latest";
const IOS_STORE_URL = SPARK_RELEASES_URL;
const IOS_STORE_WEB_URL = SPARK_RELEASES_URL;
const ANDROID_STORE_URL = "market://details?id=com.zohinx.spark.mobile";
const ANDROID_STORE_WEB_URL = SPARK_RELEASES_URL;

export const MOBILE_CHANGELOG_URL = "https://github.com/haanifaad/Spark2.0/releases";
const NOTES_TIMEOUT_MS = 10_000;
const NOTES_STALE_MS = 10 * 60_000;

const key = "openbot.mobile.appUpdate.dismissed.v1";
const otaNotesKey = "openbot.mobile.appUpdate.otaNotes.v1";

const UPDATE_CHECK_INTERVAL_MS = 15 * 60_000;
let lastUpdateCheck = Date.now();
let updateCheckRuns = false;

function isUpstreamOpenBotApi(apiUrl: string | null): boolean {
  if (!apiUrl) return false;
  try {
    const host = new URL(apiUrl).hostname.toLowerCase();
    return host === "openbot.run" || host.endsWith(".openbot.run");
  } catch {
    return false;
  }
}

async function checkForDownloadableUpdate(): Promise<void> {
  // Upstream OpenBot OTA updates are disconnected for SPARK builds.
  return;
}

const useDismissedAppUpdate = create<{ dismissed: string | null; ready: boolean }>(() => ({
  dismissed: null,
  ready: false,
}));

async function loadDismissedAppUpdate(): Promise<void> {
  if (useDismissedAppUpdate.getState().ready) return;
  try {
    const stored = await SecureStore.getItemAsync(key);
    if (!useDismissedAppUpdate.getState().ready) useDismissedAppUpdate.setState({ dismissed: stored });
  } finally {
    useDismissedAppUpdate.setState({ ready: true });
  }
}

export async function dismissAppUpdate(update: AppUpdate): Promise<void> {
  useDismissedAppUpdate.setState({ dismissed: update.id, ready: true });
  await SecureStore.setItemAsync(key, update.id);
}

interface OtaNotesRecord {
  seen: string | null;
  pending: { updateId: string; version: string } | null;
}

const useOtaNotesSeen = create<{ seen: string | null; ready: boolean }>(() => ({ seen: null, ready: false }));
let otaNotesRecord: OtaNotesRecord = { seen: null, pending: null };

function parseOtaNotesRecord(raw: string | null): OtaNotesRecord {
  const fields = storedFields(raw);
  const seen = fields?.get("seen");
  const pending = fields?.get("pending");
  return {
    seen: isString(seen) ? seen : null,
    pending:
      isDynamicRecord(pending) && isString(pending.updateId) && isString(pending.version)
        ? { updateId: pending.updateId, version: pending.version }
        : null,
  };
}

async function loadOtaNotesSeen(): Promise<void> {
  if (useOtaNotesSeen.getState().ready) return;
  try {
    const record = parseOtaNotesRecord(await SecureStore.getItemAsync(otaNotesKey));
    const running = Updates.isEmbeddedLaunch ? null : Updates.updateId;
    const installed = record.pending && running && record.pending.updateId.toLowerCase() === running.toLowerCase();
    otaNotesRecord = installed && record.pending ? { seen: record.pending.version, pending: null } : record;
    if (installed) await SecureStore.setItemAsync(otaNotesKey, JSON.stringify(otaNotesRecord));
    useOtaNotesSeen.setState({ seen: otaNotesRecord.seen });
  } catch (error) {
    supportLog.add(
      "warn",
      "app",
      `The update notes state could not load: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    useOtaNotesSeen.setState({ ready: true });
  }
}

export async function rememberShownOtaNotes(updateId: string, version: string): Promise<void> {
  if (!useOtaNotesSeen.getState().ready) return;
  otaNotesRecord = { ...otaNotesRecord, pending: { updateId, version } };
  await SecureStore.setItemAsync(otaNotesKey, JSON.stringify(otaNotesRecord));
}

let rollbackFetched = false;

async function fetchRollback(): Promise<void> {
  // Upstream OpenBot rollback fetches are disconnected for SPARK builds.
  return;
}

function downloadedUpdateId(update: Updates.UpdateInfo): string {
  return update.type === Updates.UpdateInfoType.NEW
    ? `ota:${update.updateId}`
    : `ota:rollback:${update.createdAt.toISOString()}`;
}

export function useAppUpdate(): AppUpdate | null {
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl ?? null;
  const latest = useLatestAppVersion(apiUrl ?? "");
  const { isUpdatePending, downloadedUpdate, availableUpdate } = Updates.useUpdates();
  const rollbackWaits = availableUpdate?.type === Updates.UpdateInfoType.ROLLBACK && !isUpdatePending;
  const dismissed = useDismissedAppUpdate((state) => (state.ready ? state.dismissed : undefined));

  useEffect(() => {
    void loadDismissedAppUpdate();
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkForDownloadableUpdate();
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (rollbackWaits) void fetchRollback();
  }, [rollbackWaits]);
  useMobileFeaturesRefresh(apiUrl, { onAppActive: true });

  if (dismissed === undefined || isUpstreamOpenBotApi(apiUrl)) return null;
  const current = currentAppVersion();
  const update: AppUpdate | null =
    isUpdatePending && downloadedUpdate
      ? {
          kind: "ready",
          id: downloadedUpdateId(downloadedUpdate),
          updateId: downloadedUpdate.type === Updates.UpdateInfoType.NEW ? downloadedUpdate.updateId : null,
        }
      : latest && current && isNewerMobileVersion(latest, current)
        ? { kind: "store", id: `store:${latest}`, version: latest }
        : null;
  return update && update.id !== dismissed ? update : null;
}

export async function installAppUpdate(update: AppUpdate, reloadColor: string): Promise<void> {
  if (update.kind === "ready") {
    await reloadAppOnce(reloadColor);
    return;
  }
  await openStorePage();
}

export async function openStorePage({ review = false }: { review?: boolean } = {}): Promise<void> {
  const query = review && isIOS ? "?action=write-review" : "";
  const [url, webUrl] = isIOS ? [IOS_STORE_URL, IOS_STORE_WEB_URL] : [ANDROID_STORE_URL, ANDROID_STORE_WEB_URL];
  await Linking.openURL(`${url}${query}`).catch(() => Linking.openURL(`${webUrl}${query}`));
}

async function fetchReleaseNotes(apiUrl: string, after: string | null, signal: AbortSignal) {
  const url = new URL(MOBILE_CHANGELOG_PATH, apiUrl);
  url.searchParams.set("platform", isIOS ? "ios" : "android");
  if (after) url.searchParams.set("after", after);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  const timeout = setTimeout(abort, NOTES_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), { signal: controller.signal });
    if (!response.ok) throw new Error(`The release notes answered ${response.status}.`);
    const notes = parseMobileReleaseNotes(await response.json());
    if (!notes) throw new Error("The release notes could not be read.");
    return notes;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

export function useAppUpdateNotes(enabled: boolean) {
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl ?? null;
  const after = devLatestAppVersion() ? null : currentAppVersion();
  return useQuery<MobileReleaseNotes[]>({
    queryKey: ["app-update-notes", apiUrl, after],
    enabled: enabled && apiUrl !== null && !isUpstreamOpenBotApi(apiUrl),
    retry: false,
    staleTime: NOTES_STALE_MS,
    queryFn: ({ signal }) => fetchReleaseNotes(apiUrl ?? "", after, signal),
  });
}

function isUpdateOf(version: string, base: string): boolean {
  return version.startsWith(`${base}.`) && version.split(".").length === 4;
}

export function newestReleaseVersion(releases: readonly MobileReleaseNotes[]): string | null {
  return releases.reduce<string | null>(
    (newest, release) => (newest === null || isNewerMobileVersion(release.version, newest) ? release.version : newest),
    null,
  );
}

export function useOtaUpdateNotes(enabled: boolean) {
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl ?? null;
  const base = currentAppVersion();
  const seen = useOtaNotesSeen((state) => (state.ready ? state.seen : undefined));
  useEffect(() => {
    void loadOtaNotesSeen();
  }, []);
  return useQuery<MobileReleaseNotes[]>({
    queryKey: ["ota-update-notes", apiUrl, base, seen],
    enabled: enabled && apiUrl !== null && !isUpstreamOpenBotApi(apiUrl) && base !== null && seen !== undefined,
    retry: false,
    staleTime: NOTES_STALE_MS,
    queryFn: async ({ signal }) => {
      const releases = await fetchReleaseNotes(apiUrl ?? "", base, signal);
      return releases.filter(
        (release) =>
          base !== null &&
          isUpdateOf(release.version, base) &&
          (!seen || !isUpdateOf(seen, base) || isNewerMobileVersion(release.version, seen)),
      );
    },
  });
}
