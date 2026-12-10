import { UiGallery } from "../features/devtools/components/UiGallery";

/** /dev/ui: registered only in development (src/app/router.tsx). */
export function DevUiRoute() {
  return <UiGallery />;
}
