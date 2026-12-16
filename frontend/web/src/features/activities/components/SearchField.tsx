import { Search } from "lucide-react";
import { useEffect, useRef } from "react";
import { Input } from "../../../components/ui/input";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { SEARCH_MAX } from "../explore-filters";

/**
 * The activity search field (For You and /search, T-W2.05). It searches on Enter only: nothing is
 * sent while typing, nothing is kept (no recent searches, no local storage) and the term is never
 * logged or sent as an analytics event. Ctrl/Cmd+K focuses it (ui-spec).
 */
export function SearchField({
  defaultValue = "",
  onSearch,
  className,
}: {
  defaultValue?: string;
  /** The trimmed term; may be empty or too short, the search page explains. */
  onSearch: (term: string) => void;
  /** Sizing from the caller's layout (For You sits it in a wrapping row). */
  className?: string;
}) {
  const { t } = useAppTranslation();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);

  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch((input.current?.value ?? "").trim());
      }}
    >
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted"
      />
      <Input
        ref={input}
        // Remount when the URL's term changes (back and forward).
        key={defaultValue}
        type="search"
        name="q"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={SEARCH_MAX}
        defaultValue={defaultValue}
        aria-label={t("home:search.label")}
        placeholder={t("home:search.placeholder")}
        className="pl-12"
      />
    </form>
  );
}
