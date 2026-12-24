// The brand font (D-43), bundled with the app through expo-font: Inter for all text, 600 at the
// heaviest. Chinese text falls back to the system font.
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from "@expo-google-fonts/inter";
import { useFonts } from "expo-font";

/** True once the fonts are ready; a load error also returns true so the system font is used. */
export function useAppFonts(): boolean {
  const [loaded, error] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold });
  return loaded || error !== null;
}
