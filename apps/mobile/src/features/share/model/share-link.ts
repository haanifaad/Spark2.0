export function isIncomingShareLink(path: string): boolean {
  try {
    const url = new URL(path);
    return url.protocol === "spark:" && url.host === "expo-sharing";
  } catch {
    return false;
  }
}
