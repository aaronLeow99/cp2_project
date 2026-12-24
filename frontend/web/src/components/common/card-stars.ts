import { useEffect, useState } from "react";

type CardStars = typeof import("./ActivityPlaceholder");

/** Kept for the rest of the visit, so only the first cards can ever wait for it. */
let stars: CardStars | undefined;

/**
 * The star drawings of the activity cards, loaded on demand: pages without cards, such as sign-in
 * and Settings, never fetch them. A card's skeleton asks for them too, so they are normally here
 * before the activities are. They are decoration: a card is complete before they come, and also when
 * they cannot be loaded (the next card asks again).
 */
export function useCardStars(): CardStars | undefined {
  const [loaded, setLoaded] = useState(stars);
  useEffect(() => {
    if (loaded) return;
    void import("./ActivityPlaceholder").then(
      (module) => {
        stars = module;
        setLoaded(module);
      },
      () => undefined,
    );
  }, [loaded]);
  return loaded;
}
