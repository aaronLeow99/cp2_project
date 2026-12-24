// The saved theme and language, kept in the app's private storage so the first screen after a start
// already has them, also without a network. The server's copy still wins once it is read. Deleted on
// sign-out.
import { File, Paths } from "expo-file-system";

import { parsePreferences, type SavedPreferences } from "./preferences";

const preferencesFile = () => new File(Paths.document, "preferences.json");

export function readPreferencesFile(): SavedPreferences | null {
  try {
    const file = preferencesFile();
    return file.exists ? parsePreferences(file.textSync()) : null;
  } catch {
    return null;
  }
}

export function writePreferencesFile(saved: SavedPreferences): void {
  try {
    preferencesFile().write(JSON.stringify(saved));
  } catch {
    // No room: the next start follows the phone until the settings are read.
  }
}

export function deletePreferencesFile(): void {
  try {
    const file = preferencesFile();
    if (file.exists) file.delete();
  } catch {
    // Nothing saved to remove.
  }
}
