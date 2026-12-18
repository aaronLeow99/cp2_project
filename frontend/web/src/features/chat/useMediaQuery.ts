import { useEffect, useState } from "react";

/** Whether a CSS media query matches now, following changes. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * Keeps `--chat-vh` at the height of the visual viewport on a phone, so the composer stays above the
 * on-screen keyboard (which `100dvh` does not follow on iOS).
 */
export function useVisualViewportHeight(
  element: { current: HTMLElement | null },
  enabled: boolean,
) {
  useEffect(() => {
    const viewport = window.visualViewport;
    const target = element.current;
    if (!enabled || !viewport || !target) return;
    const apply = () => target.style.setProperty("--chat-vh", `${viewport.height}px`);
    apply();
    viewport.addEventListener("resize", apply);
    viewport.addEventListener("scroll", apply);
    return () => {
      viewport.removeEventListener("resize", apply);
      viewport.removeEventListener("scroll", apply);
      target.style.removeProperty("--chat-vh");
    };
  }, [element, enabled]);
}
