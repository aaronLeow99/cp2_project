import ctypes
import math
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageCms, UnidentifiedImageError
from PIL.WebPImagePlugin import WebPImageFile

from gatherx.modules.media.exceptions import MediaTooLarge, MediaUnavailable, UnsupportedImage
from gatherx.modules.media.schemas import MediaKind

_MIB = 1024 * 1024
MAX_OUTPUT_BYTES = 2 * _MIB
_SRGB_PROFILE = ImageCms.createProfile("sRGB")

_EXIF_ORIENTATION_TAG = 274
_ORIENTATION_TRANSPOSE = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}
_SWAPS_AXES = frozenset({5, 6, 7, 8})
_TILED_ALPHA_PIXEL_THRESHOLD = 4_000_000
_TILED_STRIP_HEIGHT = 128

# Serialize image decoding onto one dedicated thread so at most one decoded image exists at a time
# and native allocators never retain per-thread arenas across FastAPI worker threads.
MAX_QUEUED_ENCODES = 6
ENCODE_WAIT_TIMEOUT_SECONDS = 15.0
_ENCODE_QUEUE = threading.BoundedSemaphore(MAX_QUEUED_ENCODES)
_ENCODE_SLOT = threading.Lock()
_LIBC_LOCK = threading.Lock()
_LIBC: ctypes.CDLL | None = None
_LIBC_INITIALIZED = False


@dataclass(frozen=True)
class ImageLimits:
    bytes: int
    edge: int
    pixels: int
    output: tuple[int, int]


LIMITS = {
    MediaKind.AVATAR: ImageLimits(_MIB, 4096, 12_000_000, (400, 400)),
    MediaKind.BANNER: ImageLimits(2 * _MIB, 8192, 16_000_000, (1500, 500)),
    MediaKind.COVER: ImageLimits(5 * _MIB, 8192, 24_000_000, (1600, 900)),
}


def _configure_allocator() -> None:
    """Keep glibc large image buffers on mmap/munmap instead of retaining thread arena heaps."""
    global _LIBC, _LIBC_INITIALIZED
    if not sys.platform.startswith("linux"):
        return
    with _LIBC_LOCK:
        if _LIBC_INITIALIZED:
            return
        _LIBC_INITIALIZED = True
        try:
            libc = ctypes.CDLL("libc.so.6")
        except OSError:
            return
        _LIBC = libc
        try:
            # M_MMAP_THRESHOLD (-3): pin at 128 KiB so glibc does not dynamically raise it to
            # 32 MiB and hoard freed decode/resample buffers in the worker thread's arena.
            libc.mallopt.argtypes = [ctypes.c_int, ctypes.c_int]
            libc.mallopt.restype = ctypes.c_int
            libc.mallopt(-3, 128 * 1024)
        except AttributeError, OSError:
            pass
        try:
            libc.malloc_trim.argtypes = [ctypes.c_size_t]
            libc.malloc_trim.restype = ctypes.c_int
        except AttributeError, OSError:
            pass


def _trim_heap() -> None:
    if _LIBC is None:
        return
    try:
        _LIBC.malloc_trim(0)
    except AttributeError, OSError:
        pass


_ENCODER_POOL = ThreadPoolExecutor(
    max_workers=1,
    thread_name_prefix="media-encode",
    initializer=_configure_allocator,
)


def _webp_header_size(content: bytes) -> tuple[int, int] | None:
    """Read WebP canvas dimensions from the RIFF header before WebPAnimDecoder allocates."""
    if len(content) < 25 or content[:4] != b"RIFF" or content[8:12] != b"WEBP":
        return None
    chunk = content[12:16]
    if chunk == b"VP8 ":
        if len(content) >= 30 and content[23:26] == b"\x9d\x01\x2a":
            width = int.from_bytes(content[26:28], "little") & 0x3FFF
            height = int.from_bytes(content[28:30], "little") & 0x3FFF
            return width, height
    elif chunk == b"VP8X":
        if len(content) >= 30:
            width = int.from_bytes(content[24:27], "little") + 1
            height = int.from_bytes(content[27:30], "little") + 1
            return width, height
    elif chunk == b"VP8L":
        if content[20] == 0x2F:
            bits = int.from_bytes(content[21:25], "little")
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
    return None


def _check_dimensions(width: int, height: int, limits: ImageLimits) -> None:
    if max(width, height) > limits.edge or width * height > limits.pixels:
        raise MediaTooLarge


def _draft_jpeg(
    source: Image.Image,
    raw_size: tuple[int, int],
    pre_target: tuple[int, int],
) -> None:
    """Ask libjpeg to decode at 1/2, 1/4 or 1/8 DCT resolution when well above target size."""
    if source.format != "JPEG":
        return
    raw_w, raw_h = raw_size
    target_w, target_h = pre_target
    scale = min(raw_w / target_w, raw_h / target_h)
    factor = 1
    for candidate in (8, 4, 2):
        if scale >= candidate:
            factor = candidate
            break
    if factor > 1:
        source.draft(None, (max(1, raw_w // factor), max(1, raw_h // factor)))


def _centre_crop_box(
    src_size: tuple[int, int], target_size: tuple[int, int]
) -> tuple[float, float, float, float]:
    src_w, src_h = src_size
    out_w, out_h = target_size
    src_ratio = src_w / src_h
    out_ratio = out_w / out_h
    if src_ratio == out_ratio:
        crop_w, crop_h = float(src_w), float(src_h)
    elif src_ratio > out_ratio:
        crop_w, crop_h = out_ratio * src_h, float(src_h)
    else:
        crop_w, crop_h = float(src_w), src_w / out_ratio
    left = (src_w - crop_w) * 0.5
    top = (src_h - crop_h) * 0.5
    return (left, top, left + crop_w, top + crop_h)


def _fit_lanczos(image: Image.Image, target_size: tuple[int, int]) -> Image.Image:
    width, height = image.size
    box = _centre_crop_box((width, height), target_size)
    if image.mode not in ("RGBA", "LA") or width * height <= _TILED_ALPHA_PIXEL_THRESHOLD:
        return image.resize(target_size, Image.Resampling.LANCZOS, box=box)

    # Pillow premultiplies a full copy of RGBA/LA images before resampling (+92 MiB at 24M px).
    # Resampling horizontal strips with exact Lanczos support padding matches ImageOps.fit
    # pixel-for-pixel while holding only one small strip at a time.
    left, top, right, bottom = box
    out_w, out_h = target_size
    scale_x = (right - left) / out_w
    scale_y = (bottom - top) / out_h
    pad_x = 3.0 * max(1.0, scale_x) + 1.0
    pad_y = 3.0 * max(1.0, scale_y) + 1.0
    crop_x0 = max(0, math.floor(left - pad_x))
    crop_x1 = min(width, math.ceil(right + pad_x))

    output = Image.new(image.mode, target_size)
    try:
        for y0 in range(0, out_h, _TILED_STRIP_HEIGHT):
            y1 = min(out_h, y0 + _TILED_STRIP_HEIGHT)
            src_y0 = top + y0 * scale_y
            src_y1 = top + y1 * scale_y
            crop_y0 = max(0, math.floor(src_y0 - pad_y))
            crop_y1 = min(height, math.ceil(src_y1 + pad_y))
            strip = image.crop((crop_x0, crop_y0, crop_x1, crop_y1))
            try:
                rel_box = (
                    left - crop_x0,
                    src_y0 - crop_y0,
                    right - crop_x0,
                    src_y1 - crop_y0,
                )
                resized_strip = strip.resize(
                    (out_w, y1 - y0), Image.Resampling.LANCZOS, box=rel_box
                )
                try:
                    output.paste(resized_strip, (0, y0))
                finally:
                    resized_strip.close()
            finally:
                strip.close()
    except Exception:
        output.close()
        raise
    return output


def _decode_webp_zero_copy(source: Image.Image) -> Image.Image | None:
    """Decode frame 0 of a WebP and release WebPAnimDecoder before creating the PIL wrapper."""
    if not isinstance(source, WebPImageFile):
        return None
    decoder = getattr(source, "_decoder", None)
    if decoder is None:
        return None
    raw_frame, _ = decoder.get_next()
    source._decoder = None
    del decoder
    mode, size, rawmode = source.mode, source.size, source.rawmode
    source.close()
    _trim_heap()
    return Image.frombuffer(mode, size, raw_frame, "raw", rawmode, 0, 1)


def _prepare_for_resample(source: Image.Image) -> tuple[Image.Image, bool]:
    """Return a resample-safe image and whether the caller owns a converted copy to close."""
    has_transparency = "transparency" in source.info
    mode = source.mode
    if mode in ("RGB", "RGBA", "CMYK", "L", "LA") and not (
        has_transparency and mode in ("RGB", "L")
    ):
        return source, False
    target_mode = "RGBA" if ("A" in source.getbands() or has_transparency) else "RGB"
    return source.convert(target_mode), True


def _to_srgb(frame: Image.Image, icc: object, mode: str) -> Image.Image:
    converted_input: Image.Image | None = None
    try:
        candidate = frame
        if candidate.mode == "RGBX":
            converted_input = candidate.convert("RGB")
            candidate = converted_input
        if isinstance(icc, (bytes, bytearray)) and icc:
            try:
                source_profile = ImageCms.ImageCmsProfile(BytesIO(icc))
                if candidate.mode in ("RGB", "RGBA", "CMYK", "L", "LA"):
                    converted = ImageCms.profileToProfile(
                        candidate, source_profile, _SRGB_PROFILE, outputMode=mode
                    )
                    if converted is not None:
                        return converted
            except ImageCms.PyCMSError, OSError, ValueError:
                pass
        if candidate.mode == mode:
            if converted_input is not None:
                result = converted_input
                converted_input = None
                return result
            return frame
        return candidate.convert(mode)
    finally:
        if converted_input is not None:
            converted_input.close()


def _encode_image_impl(content: bytes, limits: ImageLimits) -> bytes:
    webp_size = _webp_header_size(content)
    if webp_size is not None:
        _check_dimensions(webp_size[0], webp_size[1], limits)

    resized: Image.Image | None = None
    oriented: Image.Image | None = None
    srgb: Image.Image | None = None
    try:
        try:
            with Image.open(BytesIO(content), formats=("JPEG", "PNG", "WEBP")) as source:
                width, height = source.size
                _check_dimensions(width, height, limits)
                source.seek(0)
                icc = source.info.get("icc_profile")
                raw_orientation = source.getexif().get(_EXIF_ORIENTATION_TAG)
                orientation = raw_orientation if isinstance(raw_orientation, int) else None
                pre_target = (
                    (limits.output[1], limits.output[0])
                    if orientation in _SWAPS_AXES
                    else limits.output
                )
                _draft_jpeg(source, (width, height), pre_target)
                has_alpha = "A" in source.getbands() or "transparency" in source.info

                webp_image = _decode_webp_zero_copy(source)
                if webp_image is not None:
                    try:
                        resized = _fit_lanczos(webp_image, pre_target)
                    finally:
                        webp_image.close()
                        webp_image = None
                else:
                    source.load()
                    work, owns_work = _prepare_for_resample(source)
                    try:
                        if owns_work:
                            source.close()
                        resized = _fit_lanczos(work, pre_target)
                    finally:
                        if owns_work:
                            work.close()
                        del work
            _trim_heap()

            # Full-resolution source is closed; orientation & ICC run on the small target image.
            transpose_op = _ORIENTATION_TRANSPOSE.get(orientation) if orientation else None
            if transpose_op is not None:
                oriented = resized.transpose(transpose_op)
                resized.close()
                resized = None
                small = oriented
            else:
                small = resized

            target_mode = "RGBA" if has_alpha else "RGB"
            srgb = _to_srgb(small, icc, target_mode)
            if srgb is not small:
                small.close()
                resized = None
                oriented = None
            srgb.info.clear()
            encoded = BytesIO()
            srgb.save(encoded, format="WEBP", quality=85)
        except (Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
            raise MediaTooLarge from exc
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError, EOFError) as exc:
            raise UnsupportedImage from exc
        result = encoded.getvalue()
    finally:
        for img in (srgb, oriented, resized):
            if img is not None:
                try:
                    img.close()
                except Exception:
                    pass
        srgb = None
        oriented = None
        resized = None
        _trim_heap()
    if len(result) > MAX_OUTPUT_BYTES:
        raise MediaTooLarge
    return result


def encode_image(content: bytes, kind: MediaKind) -> bytes:
    limits = LIMITS[kind]
    if len(content) > limits.bytes:
        raise MediaTooLarge
    if not _ENCODE_QUEUE.acquire(blocking=False):
        raise MediaUnavailable
    try:
        if not _ENCODE_SLOT.acquire(timeout=ENCODE_WAIT_TIMEOUT_SECONDS):
            raise MediaUnavailable
        try:
            return _ENCODER_POOL.submit(_encode_image_impl, content, limits).result()
        finally:
            _ENCODE_SLOT.release()
    finally:
        _ENCODE_QUEUE.release()
