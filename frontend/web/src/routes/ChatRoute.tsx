import { useRef } from "react";
import { useParams } from "react-router";
import { ChatList } from "../features/chat/components/ChatList";
import { ChatRoom } from "../features/chat/components/ChatRoom";
import { useMediaQuery, useVisualViewportHeight } from "../features/chat/useMediaQuery";
import { useAppTranslation } from "../lib/i18n";
import { cn } from "../lib/cn";

/**
 * `/chat` and `/chat/:slug` (T-W4.04): list and room side by side from 768 px; on a phone the list,
 * then the room with a way back. A room fills the screen above the keyboard (the shell hides its
 * bars there).
 */
export function ChatRoute() {
  const { slug } = useParams();
  const { t } = useAppTranslation();
  const wide = useMediaQuery("(min-width: 768px)");
  const frame = useRef<HTMLDivElement>(null);
  useVisualViewportHeight(frame, !wide && Boolean(slug));
  return (
    <div
      ref={frame}
      className={cn(
        "flex w-full overflow-hidden rounded-3xl border border-border bg-surface md:h-[calc(100dvh-3rem)]",
        slug
          ? "max-md:h-(--chat-vh,100dvh) max-md:rounded-none max-md:border-0"
          : "max-md:min-h-[65dvh]",
      )}
    >
      {(wide || !slug) && <ChatList activeSlug={slug} />}
      {slug ? (
        <ChatRoom key={slug} slug={slug} />
      ) : (
        wide && <p className="m-auto p-6 text-text-muted">{t("chat:list.pick")}</p>
      )}
    </div>
  );
}
