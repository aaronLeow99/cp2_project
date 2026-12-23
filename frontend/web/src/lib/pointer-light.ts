import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * Moves an activity card's aurora with the mouse (ui-spec 3.7). It writes one transform on the
 * `[data-light]` element, at most once per frame, and never touches React: the listeners are the
 * browser's own and live only while the mouse is over the card. The card's place is measured once,
 * on entry, so moving inside it never makes the browser lay out the page. Touch and pen have no
 * hover, and with reduced motion the light does not follow.
 */
export function lightCard(event: ReactPointerEvent<HTMLElement>): void {
  if (event.pointerType !== "mouse") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const card = event.currentTarget;
  const light = card.querySelector<HTMLElement>("[data-light]");
  const box = light?.parentElement?.getBoundingClientRect();
  if (!light || !box) return;
  // Page coordinates, so scrolling under a still mouse does not throw the light off.
  const left = box.left + event.pageX - event.clientX;
  const top = box.top + event.pageY - event.clientY;
  let [x, y] = [event.pageX, event.pageY];
  let frame = 0;
  const draw = () => {
    frame = 0;
    light.style.transform = `translate(${Math.round(x - left)}px, ${Math.round(y - top)}px)`;
  };
  const follow = (move: PointerEvent) => {
    [x, y] = [move.pageX, move.pageY];
    frame ||= requestAnimationFrame(draw);
  };
  const leave = () => {
    cancelAnimationFrame(frame);
    card.removeEventListener("pointermove", follow);
    card.removeEventListener("pointerleave", leave);
  };
  draw();
  card.addEventListener("pointermove", follow, { passive: true });
  card.addEventListener("pointerleave", leave);
}
