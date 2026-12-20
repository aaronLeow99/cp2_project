from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from gatherx.modules.media.exceptions import MediaTooLarge, UnsupportedImage
from gatherx.modules.users.schemas import ProfileMediaKind

_MIB = 1024 * 1024
MAX_OUTPUT_BYTES = 2 * _MIB


@dataclass(frozen=True)
class ImageLimits:
    bytes: int
    edge: int
    pixels: int
    output: tuple[int, int]


LIMITS = {
    ProfileMediaKind.AVATAR: ImageLimits(_MIB, 4096, 12_000_000, (400, 400)),
    ProfileMediaKind.BANNER: ImageLimits(2 * _MIB, 8192, 16_000_000, (1500, 500)),
}


def encode_image(content: bytes, kind: ProfileMediaKind) -> bytes:
    limits = LIMITS[kind]
    if len(content) > limits.bytes:
        raise MediaTooLarge
    try:
        # Pillow's built-in bomb check runs on open. Apply the tighter per-slot bounds before load.
        with Image.open(BytesIO(content), formats=("JPEG", "PNG", "WEBP")) as source:
            width, height = source.size
            if max(width, height) > limits.edge or width * height > limits.pixels:
                raise MediaTooLarge
            source.seek(0)
            frame = ImageOps.exif_transpose(source)
            mode = "RGBA" if "A" in frame.getbands() or "transparency" in frame.info else "RGB"
            output = ImageOps.fit(frame.convert(mode), limits.output, Image.Resampling.LANCZOS)
            output.info.clear()
            encoded = BytesIO()
            output.save(encoded, format="WEBP", quality=85)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise MediaTooLarge from exc
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
        raise UnsupportedImage from exc
    result = encoded.getvalue()
    if len(result) > MAX_OUTPUT_BYTES:
        raise MediaTooLarge
    return result
