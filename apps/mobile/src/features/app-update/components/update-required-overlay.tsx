import { isBelowMinimumVersion } from "@spark/contracts/app-minimum-version";
import { Typography } from "heroui-native";
import { useState } from "react";
import { openStorePage } from "@/features/app-update/model/app-update";
import { useMobileSession } from "@/features/auth/context/mobile-session-context";
import { BlockingOverlay, BlockingSheet } from "@/shared/components/states/blocking-sheet";
import { currentAppVersion, useMinimumAppVersion, useMobileFeaturesRefresh } from "@/shared/lib/mobile-features";
import { useText } from "@/shared/lib/text";
import { CircleArrowUp } from "@/shared/ui/icons";

function isUpstreamOpenBotApi(apiUrl: string | null): boolean {
  if (!apiUrl) return false;
  try {
    const host = new URL(apiUrl).hostname.toLowerCase();
    return host === "openbot.run" || host.endsWith(".openbot.run");
  } catch {
    return false;
  }
}

export function UpdateRequiredOverlay() {
  const { session } = useMobileSession();
  const apiUrl = session?.apiUrl ?? null;
  const minimum = useMinimumAppVersion(apiUrl ?? "");
  const current = currentAppVersion();

  useMobileFeaturesRefresh(apiUrl, { onAppActive: true });

  // Never block SPARK users with upstream OpenBot minimum-version prompts.
  if (!apiUrl || isUpstreamOpenBotApi(apiUrl) || !current || !minimum || !isBelowMinimumVersion(current, minimum)) {
    return null;
  }
  return (
    <BlockingOverlay>
      <UpdateRequiredSheet version={current} minimum={minimum} />
    </BlockingOverlay>
  );
}

function UpdateRequiredSheet({ version, minimum }: { version: string; minimum: string }) {
  const { t } = useText();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function update() {
    setBusy(true);
    setFailed(false);
    try {
      await openStorePage();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BlockingSheet
      icon={CircleArrowUp}
      title={t("mobile.app.update.requiredTitle")}
      message={t("mobile.app.update.requiredBody", { version, minimum })}
      detail={
        failed ? (
          <Typography.Paragraph accessibilityLiveRegion="polite" className="mt-2 text-danger-text">
            {t("mobile.app.update.storeFailed")}
          </Typography.Paragraph>
        ) : undefined
      }
      actionLabel={t("mobile.app.update.install")}
      onAction={() => void update()}
      busy={busy}
      backdrop="canvas"
    />
  );
}
