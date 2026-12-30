// The files that Android's picker and cropper leave in the app's cache: two for each picture, with everything the
// original says about itself, such as the place it was taken. None is needed after the picture was sent.
import { Directory, File, Paths } from "expo-file-system";

/** Where expo-image-picker writes them. */
const folder = () => new Directory(Paths.cache, "ImagePicker");

function pickedFiles(): File[] {
  try {
    return folder().exists ? folder().list().filter((item) => item instanceof File) : [];
  } catch {
    return [];
  }
}

export function deletePicked(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // Android clears the cache itself when it needs the room, and the next start of the app tries again.
  }
}

/** All of them: when the app starts, for those of an app that was closed meanwhile, and at sign-out. */
export function deleteAllPicked(): void {
  pickedFiles().forEach(deletePicked);
}

/** Runs the picker, and keeps only the file that it answers with. */
export async function keepingOnlyThePicked(pick: () => Promise<File | null>): Promise<File | null> {
  const before = new Set(pickedFiles().map(({ name }) => name));
  let kept: File | null = null;
  try {
    kept = await pick();
    return kept;
  } finally {
    for (const file of pickedFiles()) if (!before.has(file.name) && file.name !== kept?.name) deletePicked(file);
  }
}
