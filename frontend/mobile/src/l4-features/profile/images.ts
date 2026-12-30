// Rules of profile pictures (A1.07). No React Native APIs, so tests/mobile/profile.test.mjs can load it.
import { AppError, type TranslationKey } from "../../lib/errors";

export type ProfileImage = "avatar" | "banner";

/** The API's limits in MiB, and the shape each picture is cut to. */
export const IMAGE_RULES = {
  avatar: { limit: 1, aspect: [1, 1], quality: 0.5 },
  banner: { limit: 2, aspect: [3, 1], quality: 0.7 },
} as const satisfies Record<ProfileImage, { limit: number; aspect: readonly [number, number]; quality: number }>;

const SIGNATURES: readonly (readonly number[])[] = [
  [0xff, 0xd8, 0xff],
  [137, 80, 78, 71, 13, 10, 26, 10],
];

function isSupported(bytes: Uint8Array): boolean {
  if (SIGNATURES.some((signature) => signature.every((byte, index) => bytes[index] === byte))) return true;
  const text = (from: number) => String.fromCharCode(...bytes.slice(from, from + 4));
  return text(0) === "RIFF" && text(8) === "WEBP";
}

/** Why the API would refuse the file, or null. The API checks again and makes its own copy. */
export function imageProblem(kind: ProfileImage, bytes: Uint8Array): TranslationKey | null {
  if (bytes.length > IMAGE_RULES[kind].limit * 1024 ** 2) return "settings:images.tooLarge";
  return isSupported(bytes) ? null : "settings:images.unsupported";
}

/** What a refused upload says. */
export function uploadError(status: number): TranslationKey {
  if (status === 413) return "settings:images.tooLarge";
  return status === 415 ? "settings:images.unsupported" : "settings:images.saveFailed";
}

/** Only the API's own picture path is asked for with the user's token. */
export const isMediaPath = (path: string): boolean => /^\/media\/(?:avatar|banner|cover)\/[0-9a-f-]+\.webp$/i.test(path);

/**
 * What an answer without a picture means: null when it is gone or not for this user, which stays so.
 * Anything else, such as a 5xx, is a failure to try again.
 */
export function noPicture(status: number): null {
  if (status === 403 || status === 404) return null;
  throw new AppError("profile:loadFailed");
}

/** Two new tries; after that the next visit to the page asks again. */
export const retryPicture = (failures: number): boolean => failures < 2;

/** Without this Android's HTTP cache saves each picture as a file, which stays there after sign-out. */
export function unsaved<T extends { headers: Record<string, string> }>(request: T) {
  return { ...request, headers: { ...request.headers, "Cache-Control": "no-store" } };
}

const CHUNK = 0x8000;

/** The picture as text that <Image> can draw, so a private one is never saved as a file. */
export function dataUri(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += CHUNK) binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  return `data:image/webp;base64,${btoa(binary)}`;
}
