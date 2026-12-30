import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { UNSAFE_DataRouterContext, useLocation, useNavigate } from "react-router";

/**
 * Back closes a window (a dialog or a sheet) before it leaves the page (ui-spec 6.1).
 *
 * Opening a window adds one entry to the browser's history; every way to close it goes one step
 * back. The ids of the open windows are in the history state. A window whose content can be built
 * again from the address also has a parameter there, so a reload opens it again. Any other window
 * is gone after a reload, and its entry with it (`leaveOverlaysOnLoad`, `OverlayCleaner`).
 *
 * The activity panel has an address of its own (panel-link.ts).
 */
type Param = readonly [name: string, value: string];

/** The windows open at an entry of the history, the first one opened first. */
function overlaysAt(state: unknown): string[] {
  const ids: unknown = (state as { overlays?: unknown } | null)?.overlays;
  return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
}
const inAddress = (id: string) => id.startsWith("?");
/** The windows on top that only the running page knows. */
function unaddressed(state: unknown): string[] {
  const ids = overlaysAt(state);
  return ids.slice(ids.map(inAddress).lastIndexOf(true) + 1);
}

/** The open windows on the page. */
const live = new Set<string>();
const watchers = new Set<() => void>();
function changed() {
  for (const tell of watchers) tell();
}
function watch(tell: () => void) {
  watchers.add(tell);
  return () => void watchers.delete(tell);
}

/** The entry that is being left: a second press must not go back twice. */
let left: string | null = null;
/** The window has done its work, so nothing is asked about what is typed in it. */
let finished = false;
/** A window that a link opened is being closed: it has no entry of its own to go back from. */
let replacing = false;

/** For `OverlayGuard`: whether a change of the address closes the window on top. */
export const isClosing = (action: string) => !finished && (action === "POP" || replacing);
/** For `OverlayGuard`: the window stays, so it can be closed again. */
export function stayOpen() {
  left = null;
  finished = false;
  replacing = false;
}

function useStepBack() {
  const { key } = useLocation();
  const navigate = useNavigate();
  const now = useRef(key);
  useLayoutEffect(() => {
    now.current = key;
    if (left === key) return;
    stayOpen();
  }, [key]);
  return useCallback(
    (done = false) => {
      if (done) finished = true;
      if (left === now.current) return;
      left = now.current;
      void navigate(-1);
    },
    [navigate],
  );
}

/**
 * Before the router starts. A page that is loaded again at the entry of a window that is gone goes
 * back to the entry of the page itself. Without this the first Back would seem to do nothing.
 */
export async function leaveOverlaysOnLoad(browser: Window): Promise<void> {
  const gone = unaddressed((browser.history.state as { usr?: unknown } | null)?.usr).length;
  if (!gone) return;
  await new Promise<void>((resolve) => {
    browser.addEventListener("popstate", () => resolve(), { once: true });
    // The page must start in any case; `OverlayCleaner` tries again.
    browser.setTimeout(resolve, 1_000);
    browser.history.go(-gone);
  });
}

/** For a change of the address in place: the state of its entry, without the windows' if none is open. */
export function keepOverlays(state: unknown): { overlays: string[] } | null {
  const overlays = overlaysAt(state);
  return overlays.length ? { overlays } : null;
}

/** Whether a window is open on the page. */
export function useAnyOverlay(): boolean {
  return useSyncExternalStore(watch, () => live.size > 0);
}

/** Leaves the entry of a window that is no longer there: after Forward, or when its page changed. */
export function OverlayCleaner() {
  const { state } = useLocation();
  // What the router does at this moment. `useNavigation` is drawn later, which is too late here.
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  const stepBack = useStepBack();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Going back would cancel it: signing out takes the drawer away on the way to sign-in.
        if (router?.state.navigation.state !== "idle") return;
        const top = unaddressed(state).at(-1);
        if (top && !live.has(top)) stepBack(true);
      });
    };
    const stop = watch(check);
    check();
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [state, router, stepBack]);
  return null;
}

export interface Overlay<T> {
  open: boolean;
  /** What it was opened with. It stays while the window closes, so its text does not change. */
  data: T | undefined;
  show: (data: T) => void;
  /** The person closes it. `OverlayGuard` can keep it open. */
  close: () => void;
  /** Closes it when its work is done, without a question about unsaved text. */
  finish: () => void;
  /** For Radix: `close` with false. Its trigger opens a window that needs no data. */
  onOpenChange: (open: boolean) => void;
}

/**
 * A window that Back closes. Without `param` it is not in the address and closed after a reload.
 * `param`: its place in the address. `keepSearch`: the window changes other parameters, and these
 * stay when it closes. `onClose`: after it has closed, in whatever way.
 */
export function useOverlay<T = void>({
  param,
  keepSearch = false,
  onClose,
}: { param?: Param; keepSearch?: boolean; onClose?: () => void } = {}): Overlay<T> {
  const location = useLocation();
  const navigate = useNavigate();
  const stepBack = useStepBack();
  const [shown, setShown] = useState<{ id: string | null; data: T }>();
  const [name, value] = param ?? [];
  const id = name === undefined ? (shown?.id ?? null) : `?${name}=${value}`;

  const open =
    name === undefined
      ? id !== null && overlaysAt(location.state).includes(id)
      : new URLSearchParams(location.search).get(name) === value;
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Forward does not open it again: what it was about may be over.
    if (!open && shown) setShown({ ...shown, id: null });
  }

  const latest = useRef({ location, open, onClose });
  useLayoutEffect(() => {
    latest.current = { location, open, onClose };
  });

  useLayoutEffect(() => {
    if (!open || id === null) return;
    live.add(id);
    changed();
    return () => {
      live.delete(id);
      changed();
    };
  }, [open, id]);

  /**
   * The other parameters, as they were last while the window was open. They come from the router and
   * not from what is drawn: a choice right before closing may not be drawn yet.
   */
  const search = useRef<string>(null);
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  useEffect(() => {
    if (!open || !keepSearch || !router) return;
    const keep = ({ location }: { location: { search: string } }) => {
      if (new URLSearchParams(location.search).get(name ?? "") === value)
        search.current = without(location.search, name);
    };
    keep(router.state);
    return router.subscribe(keep);
  }, [open, keepSearch, router, name, value]);
  const closed = useRef(!open);
  useEffect(() => {
    if (open) {
      closed.current = false;
      return;
    }
    if (closed.current) return;
    closed.current = true;
    latest.current.onClose?.();
    if (keepSearch && search.current !== null && search.current !== location.search)
      void navigate(
        { pathname: location.pathname, search: search.current, hash: location.hash },
        { replace: true, state: location.state, preventScrollReset: true },
      );
  }, [open, location, name, keepSearch, navigate]);

  const show = useCallback(
    (data: T) => {
      const { location, open } = latest.current;
      if (open) return setShown((current) => ({ id: current?.id ?? null, data }));
      const next = name === undefined ? crypto.randomUUID() : `?${name}=${value}`;
      setShown({ id: name === undefined ? next : null, data });
      const params = new URLSearchParams(location.search);
      if (name !== undefined) params.set(name, value ?? "");
      void navigate(
        {
          pathname: location.pathname,
          search: name === undefined ? location.search : `?${params}`,
          hash: location.hash,
        },
        {
          state: { ...asObject(location.state), overlays: [...overlaysAt(location.state), next] },
          mask: location.mask,
          preventScrollReset: true,
        },
      );
    },
    [name, value, navigate],
  );

  const leave = useCallback(
    (done: boolean) => {
      const { location, open } = latest.current;
      if (!open) return;
      if (name === undefined || overlaysAt(location.state).includes(`?${name}=${value}`))
        return stepBack(done);
      // Opened by a link: the entry before is another page, or another site.
      finished = done;
      replacing = true;
      void navigate(
        {
          pathname: location.pathname,
          search: without(location.search, name),
          hash: location.hash,
        },
        { replace: true, state: location.state, preventScrollReset: true },
      );
    },
    [name, value, navigate, stepBack],
  );

  return useMemo(() => {
    const close = () => leave(false);
    return {
      open,
      data: shown?.data,
      show,
      close,
      finish: () => leave(true),
      onOpenChange: (next: boolean) => (next ? show(undefined as T) : close()),
    };
  }, [open, shown, show, leave]);
}

function asObject(state: unknown): object {
  return typeof state === "object" && state !== null ? state : {};
}

function without(search: string, name: string | undefined): string {
  if (name === undefined) return search;
  const params = new URLSearchParams(search);
  params.delete(name);
  return params.size ? `?${params}` : "";
}
