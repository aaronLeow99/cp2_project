import { setStringAsync } from "expo-clipboard";

/** Puts text on the clipboard; false when the phone refused. The app never reads the clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    return await setStringAsync(text);
  } catch {
    return false;
  }
}
