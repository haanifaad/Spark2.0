const STORAGE_KEY = "openbot:recent-commands";
const MAX_RECENT_COMMANDS = 30;

function readRecentIds(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0).slice(0, MAX_RECENT_COMMANDS);
  } catch {
    return [];
  }
}

export function recordRecentCommand(key: string): void {
  if (!key) return;
  try {
    const next = [key, ...readRecentIds().filter((entry) => entry !== key)].slice(0, MAX_RECENT_COMMANDS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function recentCommandBoost(key: string): number {
  const index = readRecentIds().indexOf(key);
  if (index < 0) return 0;
  return (MAX_RECENT_COMMANDS - index) * 40;
}
