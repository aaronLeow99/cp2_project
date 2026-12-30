/**
 * A picture someone chose, before it is sent: read here, cut and made smaller in the browser. Only
 * the drawn copy is sent, so nothing the original says about itself leaves the device, such as the
 * place it was taken (INV-23).
 */

export type Size = { width: number; height: number };
/** A part of a picture, in the picture's own pixels. */
export type PhotoArea = Size & { x: number; y: number };

/** The largest activity photo that is sent, which is also the size the server keeps (ADR 0031). */
export const ACTIVITY_PHOTO = { width: 1600, height: 900 };

/** Whether it is a JPEG, PNG or WebP. Its first bytes say so; a name and a type can be wrong. */
export async function isSupportedImage(file: Blob): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const webp =
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return jpeg || png || webp;
}

/**
 * The size a part is drawn at. The part has the shape of `most`, give or take a pixel: a large one
 * is drawn at exactly `most`, so the server does not have to resize it again, and a small one as it is.
 */
export function drawnSize({ width, height }: Size, most: Size): Size {
  return width < most.width && height < most.height ? { width, height } : most;
}

/** One part of a picture as a file of its own, no larger than `most`. */
export async function cutImage(
  source: string,
  area: PhotoArea,
  most: Size,
  // Safari cannot write WebP and gives a much larger PNG for it.
  type: "image/jpeg" | "image/webp",
): Promise<Blob> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  const { width, height } = drawnSize(area, most);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  if (type === "image/jpeg") {
    // A JPEG has no transparency, and what is left out would be black.
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, width, height);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not write the picture"))),
      type,
      0.9,
    ),
  );
}
