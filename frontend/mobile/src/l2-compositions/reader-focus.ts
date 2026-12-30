import type { RefObject } from "react";
import { AccessibilityInfo, type ScrollView, type Text, type View } from "react-native";

/**
 * How long TalkBack takes to settle. After a press: the button it was on has gone. After a sheet has closed: it
 * ignores every move until 550 ms after the windows have changed, and takes longer on a slow phone.
 */
const READER_MS = { press: 500, sheet: 1000 };

/** The room above a text that was scrolled to, for the title of its card. */
const ABOVE = 96;

type Place = RefObject<Text | View | null>;
export type ReaderPage = RefObject<ScrollView | null>;

type Options = {
  after?: keyof typeof READER_MS;
  /** The page of a place that can be off the screen. */
  page?: ReaderPage;
};

/**
 * Moves a screen reader to a text or a field, once it has settled: it picks its own place first when the pressed button
 * goes away. Returns the way to call it off, for an effect.
 */
export function moveReaderTo(place: Place, { after = "press", page }: Options = {}): () => void {
  const timer = setTimeout(() => void move(place, page), READER_MS[after]);
  return () => clearTimeout(timer);
}

async function move(place: Place, page: Options["page"]) {
  const go = () => place.current && AccessibilityInfo.sendAccessibilityEvent(place.current, "focus");
  // A reader does not go to a place that is off the screen. For everybody else the page stays where it is.
  const content = page && (await AccessibilityInfo.isScreenReaderEnabled()) ? page.current?.getNativeScrollRef() : undefined;
  if (!content) return go();
  place.current?.measureLayout(content, (_x, y) => {
    page?.current?.scrollTo({ y: Math.max(0, y - ABOVE), animated: false });
    go();
  });
}
