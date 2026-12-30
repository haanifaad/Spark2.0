import { Button } from "@spark/ui";
import { createSignal, Show } from "solid-js";
import { appPort } from "../../app-port";
import { useNavigation } from "../../navigation";
import { desktopAgentLevels } from "../conversation/message-delete-access";
import { useServers } from "../servers/servers-context";
import { KnowledgeCollectionsPanel } from "../spark-features/KnowledgeCollectionsPanel";
import { filesPort } from "./files-port";
import { ServerLibrary } from "./ServerLibrary";

export function LibraryPanel(props: { serverId: string }) {
  const { servers } = useServers();
  const navigation = useNavigation();
  const [tab, setTab] = createSignal<"files" | "knowledge">("files");
  return (
    <div style={{ display: "flex", "flex-direction": "column", height: "100%", "min-height": 0, "min-width": 0, overflow: "hidden" }}>
      <div style={{ display: "flex", gap: "6px", padding: "8px 16px", "border-bottom": "1px solid var(--border)", "flex-shrink": 0, "flex-wrap": "wrap" }}>
        <Button type="button" size="xs" variant={tab() === "files" ? "default" : "ghost"} onClick={() => setTab("files")}>
          Files
        </Button>
        <Button type="button" size="xs" variant={tab() === "knowledge" ? "default" : "ghost"} onClick={() => setTab("knowledge")}>
          Knowledge Collections (FTS RAG)
        </Button>
      </div>
      <div style={{ flex: 1, "min-height": 0, "min-width": 0 }}>
        <Show
          when={tab() === "knowledge"}
          fallback={
            <ServerLibrary
              serverId={props.serverId}
              server={servers().find((candidate) => candidate.id === props.serverId)}
              calls={filesPort}
              levels={desktopAgentLevels}
              onShowInChat={navigation.selectGlobalSearchMessage}
              onOpenUrl={(url) => void appPort().openUrl(url)}
            />
          }
        >
          <KnowledgeCollectionsPanel serverId={props.serverId} />
        </Show>
      </div>
    </div>
  );
}
