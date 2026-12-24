import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(changed: () => void) {
  const subscription = AppState.addEventListener("change", changed);
  return () => subscription.remove();
}

/** True while the app is in the foreground. */
export function useAppActive(): boolean {
  return useSyncExternalStore(subscribe, () => AppState.currentState === "active");
}
