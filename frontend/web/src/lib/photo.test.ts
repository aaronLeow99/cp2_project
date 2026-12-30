import { describe, expect, it } from "vitest";
import { ACTIVITY_PHOTO, drawnSize, isSupportedImage } from "./photo";

const file = (...bytes: number[]) => new Blob([new Uint8Array(bytes)]);
const ascii = (text: string) => [...text].map((letter) => letter.charCodeAt(0));

describe("isSupportedImage", () => {
  it.each([
    ["JPEG", file(0xff, 0xd8, 0xff, 0xe1, 0, 0)],
    ["PNG", file(137, 80, 78, 71, 13, 10, 26, 10, 0, 0)],
    ["WebP", file(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBP"), 0)],
  ])("takes a %s by its first bytes", async (_, blob) => {
    expect(await isSupportedImage(blob)).toBe(true);
  });

  it.each([
    ["an iPhone's HEIC", file(0, 0, 0, 24, ...ascii("ftypheic"), 0, 0)],
    ["an AVIF", file(0, 0, 0, 24, ...ascii("ftypavif"), 0, 0)],
    ["a GIF", file(...ascii("GIF89a"), 0, 0, 0, 0, 0, 0)],
    ["a sound in the same kind of file as a WebP", file(...ascii("RIFF0000WAVE"))],
    ["a text called a photo", new Blob(["photo"], { type: "image/jpeg" })],
    ["an empty file", new Blob([])],
  ])("refuses %s", async (_, blob) => {
    expect(await isSupportedImage(blob)).toBe(false);
  });
});

describe("drawnSize", () => {
  it.each([
    ["a phone's photo", [8000, 4500], [1600, 900]],
    ["exactly the largest one", [1600, 900], [1600, 900]],
    ["a small one, which is not enlarged", [640, 360], [640, 360]],
    // The part is measured in whole pixels, so its shape can be a pixel off.
    ["one that is a pixel too high", [3200, 1801], [1600, 900]],
    ["one that is a pixel too wide", [1601, 900], [1600, 900]],
  ])("draws %s", (_, [width, height], [wide, high]) => {
    expect(drawnSize({ width, height }, ACTIVITY_PHOTO)).toEqual({ width: wide, height: high });
  });
});
