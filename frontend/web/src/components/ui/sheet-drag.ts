/** `touch.slop`: this far is still a tap. */
const SLOP = 8;
/** `sheet.dismiss`: this share of the sheet's height, or this speed downwards in px per ms. */
const FAR = 0.4;
const FAST = 0.8;
/** The speed is that of the last part of the pull, so one late small move does not hide a swipe. */
const RECENT = 100;
/** The way back, when the sheet was not pulled far enough. */
const BACK = 200;

/**
 * Pulls a bottom sheet down to close it (ui-spec 6.1, 9.1). A drag starts only on a `data-drag` part
 * of the sheet, whose `touch-action` is none, so it never fights the scrolling of the rest. It moves
 * one transform and nothing else. A cancelled pointer puts the sheet back. Returns the clean-up.
 */
export function dragToClose(sheet: HTMLElement, onClose: () => void): () => void {
  let pointer: number | null = null;
  let start = { x: 0, y: 0 };
  let dragging = false;
  let pulled = 0;
  let trail: { y: number; at: number }[] = [];

  const follow = ({ clientY: y, timeStamp: at }: PointerEvent) => {
    trail = [...trail.filter((point) => at - point.at < RECENT), { y, at }];
  };
  const place = (y: number) => {
    pulled = Math.max(0, y);
    sheet.style.transform = pulled ? `translateY(${pulled}px)` : "";
  };
  const back = () => {
    const from = sheet.style.transform;
    place(0);
    if (!from || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    sheet.animate([{ transform: from }, { transform: "none" }], {
      duration: BACK,
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    });
  };
  const down = (event: PointerEvent) => {
    const target = event.target as Element;
    if (pointer !== null || !event.isPrimary || event.button !== 0) return;
    // A sheet only below 768 px; above it the panel is a centred dialog.
    if (window.matchMedia("(min-width: 48rem)").matches) return;
    if (!target.closest("[data-drag]") || target.closest("button, a")) return;
    pointer = event.pointerId;
    start = { x: event.clientX, y: event.clientY };
    trail = [];
    follow(event);
  };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    const [x, y] = [event.clientX - start.x, event.clientY - start.y];
    if (!dragging) {
      if (Math.hypot(x, y) < SLOP) return;
      // Sideways or up first: not this gesture, and it stays that way until the finger leaves.
      if (y <= Math.abs(x)) {
        pointer = null;
        return;
      }
      dragging = true;
      sheet.setPointerCapture(event.pointerId);
    }
    follow(event);
    place(y);
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    if (!dragging) return;
    dragging = false;
    // A finger that rested before it left was not a swipe: nothing recent is left of it.
    const [first, ...rest] = trail.filter((point) => event.timeStamp - point.at < RECENT);
    const last = rest.at(-1);
    const swipe =
      last !== undefined && last.y - first.y > FAST * Math.max(1, event.timeStamp - first.at);
    if (event.type === "pointerup" && (swipe || pulled > sheet.offsetHeight * FAR)) onClose();
    else back();
  };
  sheet.addEventListener("pointerdown", down);
  sheet.addEventListener("pointermove", move);
  sheet.addEventListener("pointerup", end);
  sheet.addEventListener("pointercancel", end);
  return () => {
    sheet.removeEventListener("pointerdown", down);
    sheet.removeEventListener("pointermove", move);
    sheet.removeEventListener("pointerup", end);
    sheet.removeEventListener("pointercancel", end);
  };
}
