import { Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Input } from "../../../components/ui/input";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { SEARCH_DEBOUNCE, SEARCH_MAX } from "../explore-filters";

/**
 * Explore's search field (ui-spec 6.2). It searches while typing, 250 ms after the last key, and at
 * once on Enter; not while an input method is still composing a word. Nothing typed is kept (no
 * recent searches, no local storage), logged or sent as an analytics event. Ctrl/Cmd+K focuses it.
 */
export function SearchField({
  value,
  onSearch,
  focused = false,
  className,
}: {
  /** The term in the address; a change from elsewhere (Back, a link) shows in the field. */
  value: string;
  /** The trimmed term; may be empty or too short, the page explains. */
  onSearch: (term: string) => void;
  /** Focus it when the page opens: the user pressed the search field of Home. */
  focused?: boolean;
  className?: string;
}) {
  const { t } = useAppTranslation();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<number>(undefined);
  /** The last term this field sent: the address then repeats it, and the text stays as typed. */
  const sent = useRef(value);

  useEffect(() => {
    if (value === sent.current || !input.current) return;
    window.clearTimeout(timer.current);
    sent.current = value;
    input.current.value = value;
  }, [value]);
  useEffect(() => {
    if (focused) input.current?.focus();
  }, [focused]);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", focus);
    return () => {
      window.removeEventListener("keydown", focus);
      window.clearTimeout(timer.current);
    };
  }, []);

  const send = () => {
    window.clearTimeout(timer.current);
    const term = (input.current?.value ?? "").trim();
    if (term === sent.current) return;
    sent.current = term;
    onSearch(term);
  };
  const sendSoon = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(send, SEARCH_DEBOUNCE);
  };

  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted"
      />
      <Input
        ref={input}
        type="search"
        name="q"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={SEARCH_MAX}
        defaultValue={value}
        aria-label={t("home:search.label")}
        placeholder={t("home:search.placeholder")}
        onChange={(event) => {
          if (!(event.nativeEvent as InputEvent).isComposing) sendSoon();
        }}
        onCompositionStart={() => window.clearTimeout(timer.current)}
        onCompositionEnd={sendSoon}
        className="peer pr-12 pl-12 text-ellipsis [&::-webkit-search-cancel-button]:hidden"
      />
      <button
        type="button"
        aria-label={t("explore:search.clear")}
        onClick={() => {
          if (!input.current) return;
          input.current.value = "";
          send();
          input.current.focus();
        }}
        className="absolute top-1/2 right-0.5 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-text-muted peer-placeholder-shown:hidden hover:text-text focus-visible:outline-2 focus-visible:outline-ring md:size-10"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </form>
  );
}
