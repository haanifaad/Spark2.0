import type { ConversationExportFormat } from "@spark/contracts/ipc";
import { Button, Checkbox, Copy, Dialog, Download, FileText, Share2, X } from "@spark/ui";
import { useText } from "@spark/ui/text";
import { createSignal } from "solid-js";

export interface ConversationExportOptions {
  includeTools: boolean;
  includeNotes: boolean;
}

export function ConversationExportDialog(props: {
  open: boolean;
  title: string;
  hasContent: boolean;
  busy?: boolean | undefined;
  onClose: () => void;
  onExport: (format: ConversationExportFormat, options: ConversationExportOptions) => void | Promise<void>;
}) {
  const { t } = useText();
  const [includeTools, setIncludeTools] = createSignal(false);
  const [includeNotes, setIncludeNotes] = createSignal(false);
  const options = (): ConversationExportOptions => ({
    includeTools: includeTools(),
    includeNotes: includeNotes(),
  });

  return (
    <Dialog.Root open={props.open} onOpenChange={(open: boolean) => !open && props.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay class="ui-confirm-dialog-overlay">
          <Dialog.Content as="section" class="ui-confirm-dialog conversation-export-dialog">
            <div class="conversation-export-head">
              <div class="conversation-export-title-wrap">
                <Dialog.Title class="conversation-export-title">{t("chat.export.title")}</Dialog.Title>
                <p class="conversation-export-subtitle" dir="auto">
                  {props.title}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("common.close")}
                onClick={props.onClose}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <p class="conversation-export-description">{t("chat.export.description")}</p>
            <div class="conversation-export-options">
              <label class="conversation-export-option">
                <Checkbox
                  checked={includeTools()}
                  onChange={(event) => setIncludeTools(event.currentTarget.checked)}
                />
                <span>{t("chat.export.includeTools")}</span>
              </label>
              <label class="conversation-export-option">
                <Checkbox
                  checked={includeNotes()}
                  onChange={(event) => setIncludeNotes(event.currentTarget.checked)}
                />
                <span>{t("chat.export.includeNotes")}</span>
              </label>
            </div>
            <div class="conversation-export-actions">
              <Button
                type="button"
                variant="outline"
                disabled={!props.hasContent || props.busy}
                onClick={() => void props.onExport("markdown", options())}
              >
                <FileText aria-hidden="true" />
                {t("chat.export.markdown")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!props.hasContent || props.busy}
                onClick={() => void props.onExport("html", options())}
              >
                <Share2 aria-hidden="true" />
                {t("chat.export.html")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!props.hasContent || props.busy}
                onClick={() => void props.onExport("pdf", options())}
              >
                <Download aria-hidden="true" />
                {t("chat.export.pdf")}
              </Button>
              <Button
                type="button"
                disabled={!props.hasContent || props.busy}
                onClick={() => void props.onExport("clipboard", options())}
              >
                <Copy aria-hidden="true" />
                {t("chat.export.copy")}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
