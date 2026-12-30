import { useState } from "react";
import Cropper from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import { cn } from "../../lib/cn";
import type { PhotoArea } from "../../lib/photo";

/**
 * Choosing the part of a picture that is kept: drag it, or focus it and use the arrow keys, and zoom
 * with the slider or two fingers. It brings react-easy-crop, so only a dialog that loads on demand
 * may import it. It measures its place once, so that dialog fades in and does not grow.
 */
export function ImageCropper({
  image,
  aspect,
  round = false,
  className,
  label,
  zoomLabel,
  onArea,
  onUnreadable,
}: {
  image: string;
  aspect: number;
  round?: boolean;
  /** The size of its place. */
  className: string;
  /** What the picture is and how to move it, for a screen reader. */
  label: string;
  zoomLabel: string;
  /** The chosen part, at first and after every change. */
  onArea: (area: PhotoArea) => void;
  /** The browser cannot open the picture. */
  onUnreadable: () => void;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  return (
    <>
      <div className={cn("relative overflow-hidden rounded-md bg-surface-muted", className)}>
        <Cropper
          image={image}
          crop={crop}
          zoom={zoom}
          aspect={aspect}
          objectFit="cover"
          cropShape={round ? "round" : "rect"}
          minZoom={1}
          maxZoom={3}
          zoomWithScroll={false}
          // For each press of an arrow key, and a fifth of it with Shift. One pixel would take minutes.
          keyboardStep={10}
          disableAutomaticStylesInjection
          cropperProps={{ role: "group", "aria-label": label }}
          onCropChange={setCrop}
          onZoomChange={setZoom}
          onCropComplete={(_, pixels) => onArea(pixels)}
          mediaProps={{ onError: onUnreadable }}
        />
      </div>
      <label className="grid gap-1 text-body">
        {zoomLabel}
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          onChange={(event) => setZoom(event.currentTarget.valueAsNumber)}
          className="w-full accent-text"
        />
      </label>
    </>
  );
}
