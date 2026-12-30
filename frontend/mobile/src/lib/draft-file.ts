// The unfinished Create form, kept in the app's private storage so it survives leaving the page and
// closing the app (ui-spec section 9). One draft at a time; deleted on publish and on sign-out.
import { File, Paths } from "expo-file-system";

const draftFile = () => new File(Paths.document, "create-draft.json");

export function readDraftFile(): string | null {
  try {
    const file = draftFile();
    return file.exists ? file.textSync() : null;
  } catch {
    return null;
  }
}

export function writeDraftFile(text: string): void {
  try {
    draftFile().write(text);
  } catch {
    // No room: the form still works, only without a saved copy.
  }
}

export function deleteDraftFile(): void {
  try {
    const file = draftFile();
    if (file.exists) file.delete();
  } catch {
    // Nothing saved to remove.
  }
}
