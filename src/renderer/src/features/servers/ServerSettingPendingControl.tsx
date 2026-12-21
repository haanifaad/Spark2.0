import { ItemActions, Skeleton } from "@spark/ui";
import { useText } from "@spark/ui/text";

export function ServerSettingPendingControl(props: { wide?: boolean }) {
  const { t } = useText();
  return (
    <ItemActions>
      <Skeleton
        class={
          props.wide
            ? "server-settings-pending-control server-settings-pending-wide"
            : "server-settings-pending-control"
        }
      />
      <span class="sr-only" role="status">
        {t("common.loading")}
      </span>
    </ItemActions>
  );
}

export function ServerSettingPendingLine() {
  return <Skeleton class="server-settings-pending-line" />;
}
