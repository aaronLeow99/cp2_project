import type { RefObject } from "react";
import { AccessibilityInfo, type Text } from "react-native";

/** How long TalkBack takes to settle after the button it was on has gone. */
const READER_MS = 500;

/**
 * Moves a screen reader to a text, once it has settled: it picks its own place first when the pressed button
 * goes away. Returns the way to call it off, for an effect.
 */
export function moveReaderTo(text: RefObject<Text | null>): () => void {
  const timer = setTimeout(() => {
    if (text.current) AccessibilityInfo.sendAccessibilityEvent(text.current, "focus");
  }, READER_MS);
  return () => clearTimeout(timer);
}
