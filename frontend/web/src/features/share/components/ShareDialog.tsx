import { Copy, ExternalLink, Share2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useId, useRef } from "react";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../../../components/ui/dialog";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { notify } from "../../../components/ui/toast";
import { useAppTranslation } from "../../../lib/i18n";
import { activitySharePath } from "../links";

export function ShareDialog({ slug, title }: { slug: string; title: string }) {
  const { t } = useAppTranslation();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const url = window.location.origin + activitySharePath(slug);
  const encoded = encodeURIComponent(url);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      notify("success", t("activity:share.copied"));
    } catch {
      field.current?.focus();
      field.current?.select();
      notify("error", t("activity:share.copyFailed"));
    }
  }

  async function nativeShare() {
    try {
      await navigator.share({ title, url });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        notify("error", t("activity:share.nativeFailed"));
      }
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Share2 aria-hidden="true" />
          {t("activity:share.open")}
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel={t("common:close")}
        className="max-h-[calc(100dvh-2rem)] overflow-auto"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          copyButton.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("activity:share.title")}</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id}>{t("activity:share.link")}</Label>
          <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center">
            <Input
              id={id}
              ref={field}
              readOnly
              className="min-w-0 sm:flex-1"
              value={url}
              onFocus={(event) => event.target.select()}
            />
            <Button ref={copyButton} onClick={() => void copy()}>
              <Copy aria-hidden="true" />
              {t("activity:share.copy")}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {typeof navigator.share === "function" && (
            <Button variant="outline" onClick={() => void nativeShare()}>
              {t("activity:share.native")}
            </Button>
          )}
          <Button variant="outline" asChild>
            <a href={"https://wa.me/?text=" + encoded} target="_blank" rel="noopener noreferrer">
              {t("activity:share.whatsapp")} <ExternalLink aria-hidden="true" />
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a
              href={"https://t.me/share/url?url=" + encoded}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("activity:share.telegram")} <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        </div>
        <figure className="flex flex-col items-center gap-2">
          <div className="w-fit rounded-lg bg-qr-bg p-2 text-qr-fg">
            <QRCodeSVG
              value={url}
              title={t("activity:share.qr")}
              size={128}
              marginSize={2}
              bgColor="transparent"
              fgColor="currentColor"
            />
          </div>
          <figcaption className="text-body text-text-muted">{t("activity:share.scan")}</figcaption>
        </figure>
      </DialogContent>
    </Dialog>
  );
}
