"""Unit tests for ADR 0031 activity cover encoding, GPS/EXIF stripping, ICC->sRGB and limits."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
from io import BytesIO
from pathlib import Path
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from PIL import Image, ImageCms
from PIL.WebPImagePlugin import WebPImageFile
from redis.exceptions import RedisError

from gatherx.modules.media import images as media_images
from gatherx.modules.media.exceptions import (
    MediaRateLimited,
    MediaTooLarge,
    MediaUnavailable,
    UnsupportedImage,
)
from gatherx.modules.media.images import LIMITS, encode_image
from gatherx.modules.media.limits import UPLOAD_LIMIT, limit_upload
from gatherx.modules.media.schemas import MediaKind
from gatherx.modules.media.service import media_url


def _gps_jpeg(size: tuple[int, int] = (2000, 1500), *, orientation: int | None = None) -> bytes:
    """Create a real JPEG containing GPS coordinates (KL), camera tags and EXIF description."""
    output = BytesIO()
    with Image.new("RGB", size, (30, 140, 210)) as img:
        exif = Image.Exif()
        exif[270] = "GatherX GPS test photo"
        exif[271] = "TestCamera"
        exif[272] = "GPS-Model-X"
        if orientation is not None:
            exif[274] = orientation
        # GPSInfo IFD (tag 34853): Kuala Lumpur ~ 3°08'52"N, 101°41'13"E
        exif[34853] = {
            1: "N",
            2: (3.0, 8.0, 52.0),
            3: "E",
            4: (101.0, 41.0, 13.0),
            5: 0,
            6: 65.5,
        }
        img.save(output, format="JPEG", quality=92, exif=exif)
    return output.getvalue()


def test_inv23_cover_strips_real_gps_exif_and_outputs_1600x900_webp() -> None:
    raw = _gps_jpeg()
    with Image.open(BytesIO(raw)) as source:
        src_exif = source.getexif()
        gps_ifd = src_exif.get_ifd(34853)
        assert gps_ifd[1] == "N"
        assert gps_ifd[3] == "E"
        assert src_exif[270] == "GatherX GPS test photo"
    assert b"GatherX GPS test photo" in raw

    encoded = encode_image(raw, MediaKind.COVER)

    assert b"GatherX GPS test photo" not in encoded
    assert b"TestCamera" not in encoded
    assert b"GPS-Model-X" not in encoded
    assert b"Exif" not in encoded
    with Image.open(BytesIO(encoded)) as result:
        assert result.format == "WEBP"
        assert result.size == (1600, 900)
        assert not result.getexif()
        assert result.getexif().get_ifd(34853) == {}
        assert "exif" not in result.info
        assert "icc_profile" not in result.info
        assert "xmp" not in result.info


def test_inv23_cover_applies_exif_orientation_before_crop() -> None:
    # A 100x200 image with top half red and bottom half blue, rotated 90° CW via EXIF tag 6,
    # becomes 200x100 with right half red and left half blue before centre-cropping to 16:9.
    with Image.new("RGB", (100, 200), (220, 20, 20)) as img:
        for y in range(100, 200):
            for x in range(100):
                img.putpixel((x, y), (20, 20, 220))
        exif = Image.Exif()
        exif[274] = 6  # Rotate 90 CW -> top (red) moves to the right side.
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=95, exif=exif)

    encoded = encode_image(buf.getvalue(), MediaKind.COVER)
    with Image.open(BytesIO(encoded)) as result:
        assert result.size == (1600, 900)
        left_pixel = result.getpixel((200, 450))
        right_pixel = result.getpixel((1400, 450))
        assert isinstance(left_pixel, tuple) and isinstance(right_pixel, tuple)
        assert left_pixel[2] > left_pixel[0] + 100  # Blue on left
        assert right_pixel[0] > right_pixel[2] + 100  # Red on right


@pytest.mark.parametrize("orientation", [1, 2, 3, 4, 5, 6, 7, 8])
def test_inv23_cover_applies_all_exif_orientations_with_jpeg_draft(orientation: int) -> None:
    """Large JPEGs that trigger libjpeg draft() still land every quadrant in the right corner."""
    # Canonical upright landscape (3200x1800) with distinct quadrant colours:
    # TL=red, TR=green, BL=blue, BR=yellow.
    upright = Image.new("RGB", (3200, 1800), (220, 20, 20))
    upright.paste((20, 200, 20), (1600, 0, 3200, 900))
    upright.paste((20, 20, 220), (0, 900, 1600, 1800))
    upright.paste((230, 220, 20), (1600, 900, 3200, 1800))

    # Apply the inverse transform so applying EXIF `orientation` restores the canonical image.
    inverse = {
        1: None,
        2: Image.Transpose.FLIP_LEFT_RIGHT,
        3: Image.Transpose.ROTATE_180,
        4: Image.Transpose.FLIP_TOP_BOTTOM,
        5: Image.Transpose.TRANSPOSE,
        6: Image.Transpose.ROTATE_90,
        7: Image.Transpose.TRANSVERSE,
        8: Image.Transpose.ROTATE_270,
    }[orientation]
    stored = upright.transpose(inverse) if inverse is not None else upright
    buf = BytesIO()
    exif = Image.Exif()
    exif[274] = orientation
    stored.save(buf, format="JPEG", quality=92, exif=exif)
    if stored is not upright:
        stored.close()
    upright.close()

    encoded = encode_image(buf.getvalue(), MediaKind.COVER)
    with Image.open(BytesIO(encoded)) as result:
        assert result.size == (1600, 900)
        tl = result.getpixel((400, 225))
        tr = result.getpixel((1200, 225))
        bl = result.getpixel((400, 675))
        br = result.getpixel((1200, 675))
        assert isinstance(tl, tuple) and tl[0] > 160 and tl[1] < 80 and tl[2] < 80
        assert isinstance(tr, tuple) and tr[1] > 150 and tr[0] < 80 and tr[2] < 80
        assert isinstance(bl, tuple) and bl[2] > 160 and bl[0] < 80 and bl[1] < 80
        assert isinstance(br, tuple) and br[0] > 170 and br[1] > 170 and br[2] < 80


def test_inv23_cover_converts_non_srgb_icc_to_srgb_and_strips_profile() -> None:
    xyz_profile = ImageCms.createProfile("sRGB")
    icc_bytes = ImageCms.ImageCmsProfile(xyz_profile).tobytes()
    buf = BytesIO()
    with Image.new("RGB", (320, 180), (180, 90, 40)) as img:
        img.save(buf, format="PNG", icc_profile=icc_bytes)
    raw = buf.getvalue()
    with Image.open(BytesIO(raw)) as source:
        assert source.info.get("icc_profile")

    encoded = encode_image(raw, MediaKind.COVER)
    with Image.open(BytesIO(encoded)) as result:
        assert result.format == "WEBP"
        assert result.size == (1600, 900)
        assert "icc_profile" not in result.info

    # Opaque RGB WebP with ICC profile also goes through sRGB conversion and strips ICC.
    webp_buf = BytesIO()
    with Image.new("RGB", (320, 180), (180, 90, 40)) as img:
        img.save(webp_buf, format="WEBP", quality=90, icc_profile=icc_bytes)
    encoded_webp = encode_image(webp_buf.getvalue(), MediaKind.COVER)
    with Image.open(BytesIO(encoded_webp)) as result:
        assert result.format == "WEBP"
        assert result.size == (1600, 900)
        assert "icc_profile" not in result.info


def test_inv23_cover_handles_png_alpha_and_animated_webp_first_frame() -> None:
    png_buf = BytesIO()
    with Image.new("RGBA", (160, 90), (10, 200, 100, 128)) as img:
        img.save(png_buf, format="PNG")
    out_png = encode_image(png_buf.getvalue(), MediaKind.COVER)
    with Image.open(BytesIO(out_png)) as res:
        assert res.format == "WEBP"
        assert res.size == (1600, 900)

    anim_buf = BytesIO()
    with Image.new("RGB", (40, 20), "red") as red, Image.new("RGB", (40, 20), "blue") as blue:
        red.save(anim_buf, format="WEBP", save_all=True, append_images=[blue], duration=100)
    out_anim = encode_image(anim_buf.getvalue(), MediaKind.COVER)
    with Image.open(BytesIO(out_anim)) as res:
        assert isinstance(res, WebPImageFile)
        assert res.n_frames == 1
        assert res.size == (1600, 900)


def test_inv23_cover_rejects_oversized_and_disallowed_inputs() -> None:
    limits = LIMITS[MediaKind.COVER]
    assert limits.bytes == 5 * 1024 * 1024
    assert limits.edge == 8192
    assert limits.pixels == 24_000_000
    assert limits.output == (1600, 900)

    with pytest.raises(MediaTooLarge):
        encode_image(b"x" * (5 * 1024 * 1024 + 1), MediaKind.COVER)

    wide = BytesIO()
    Image.new("RGB", (8193, 1), "red").save(wide, format="PNG")
    with pytest.raises(MediaTooLarge):
        encode_image(wide.getvalue(), MediaKind.COVER)

    huge_pixels = BytesIO()
    Image.new("RGB", (5000, 4900), "red").save(huge_pixels, format="PNG")
    with pytest.raises(MediaTooLarge):
        encode_image(huge_pixels.getvalue(), MediaKind.COVER)

    # Oversized WebP is rejected by header bounds before WebPAnimDecoder allocates a canvas.
    # Craft a minimal VP8X header claiming 6000x5000 (30M pixels).
    vp8x_header = (
        b"RIFF"
        + (22).to_bytes(4, "little")
        + b"WEBP"
        + b"VP8X"
        + (10).to_bytes(4, "little")
        + b"\x00\x00\x00\x00"
        + (5999).to_bytes(3, "little")
        + (4999).to_bytes(3, "little")
    )
    with pytest.raises(MediaTooLarge):
        encode_image(vp8x_header, MediaKind.COVER)

    gif_buf = BytesIO()
    Image.new("RGB", (20, 20), "red").save(gif_buf, format="GIF")
    for bad in (b"not an image", b"<svg></svg>", gif_buf.getvalue()):
        with pytest.raises(UnsupportedImage):
            encode_image(bad, MediaKind.COVER)


def test_cover_media_url_and_upload_rate_limit() -> None:
    file_id = uuid4()
    assert media_url(MediaKind.COVER, file_id) == f"/media/cover/{file_id}.webp"
    assert media_url(MediaKind.COVER, None) is None

    redis = MagicMock()
    redis.eval.return_value = UPLOAD_LIMIT
    limit_upload(redis, uuid4())

    redis.eval.return_value = UPLOAD_LIMIT + 1
    with pytest.raises(MediaRateLimited):
        limit_upload(redis, uuid4())

    redis.eval.side_effect = RedisError("down")
    with pytest.raises(MediaUnavailable):
        limit_upload(redis, uuid4())


def test_encode_image_wait_timeout_and_saturated_queue_raise_503(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    small_png = BytesIO()
    with Image.new("RGB", (64, 36), "green") as img:
        img.save(small_png, format="PNG")
    payload = small_png.getvalue()

    # 1. Holding the encoder slot past ENCODE_WAIT_TIMEOUT_SECONDS raises MediaUnavailable (503).
    monkeypatch.setattr(media_images, "ENCODE_WAIT_TIMEOUT_SECONDS", 0.05)
    assert media_images._ENCODE_SLOT.acquire(blocking=False)
    try:
        with pytest.raises(MediaUnavailable):
            encode_image(payload, MediaKind.COVER)
    finally:
        media_images._ENCODE_SLOT.release()

    # 2. When the waiting queue is full, new requests fail immediately with MediaUnavailable (503).
    saturated = threading.BoundedSemaphore(1)
    assert saturated.acquire(blocking=False)
    monkeypatch.setattr(media_images, "_ENCODE_QUEUE", saturated)
    with pytest.raises(MediaUnavailable):
        encode_image(payload, MediaKind.COVER)
    saturated.release()

    # 3. Normal encoding still succeeds immediately afterwards.
    out = encode_image(payload, MediaKind.COVER)
    with Image.open(BytesIO(out)) as result:
        assert result.size == (1600, 900)


_MEMORY_WORKER_SCRIPT = r"""
import concurrent.futures
import ctypes
import gc
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("JWT_SECRET", "memory-test-secret-key-at-least-32-bytes")
os.environ.setdefault("WEB_ORIGIN", "https://gatherx.test")

from gatherx.main import app  # noqa: F401
from gatherx.modules.media.images import encode_image
from gatherx.modules.media.schemas import MediaKind


def peak_rss_bytes() -> int:
    if sys.platform == "win32":
        from ctypes import wintypes

        class PROCESS_MEMORY_COUNTERS_EX(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
                ("PrivateUsage", ctypes.c_size_t),
            ]

        counters = PROCESS_MEMORY_COUNTERS_EX()
        counters.cb = ctypes.sizeof(counters)
        kernel32 = ctypes.windll.kernel32
        kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        kernel32.K32GetProcessMemoryInfo.argtypes = [
            wintypes.HANDLE,
            ctypes.c_void_p,
            wintypes.DWORD,
        ]
        kernel32.K32GetProcessMemoryInfo.restype = wintypes.BOOL
        if not kernel32.K32GetProcessMemoryInfo(
            kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb
        ):
            raise OSError("K32GetProcessMemoryInfo failed")
        return int(counters.PeakWorkingSetSize)

    import resource

    status = Path("/proc/self/status")
    if status.exists():
        for line in status.read_text().splitlines():
            if line.startswith("VmHWM:"):
                return int(line.split()[1]) * 1024
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return int(peak if sys.platform == "darwin" else peak * 1024)


kind = MediaKind(sys.argv[1])
payload = Path(sys.argv[2]).read_bytes()
concurrency = int(sys.argv[3])

with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as pool:
    futures = [pool.submit(encode_image, payload, kind) for _ in range(concurrency)]
    sizes = [len(fut.result()) for fut in futures]

gc.collect()
print(json.dumps({"peak_bytes": peak_rss_bytes(), "outputs": sizes}))
"""


def test_concurrent_max_image_uploads_stay_under_450mb_rss(tmp_path: Path) -> None:
    """Measure real OS peak RSS of the full API process across 3 concurrent max-size uploads."""
    rss_limit_bytes = 450_000_000  # 450 MB ceiling under compose.prod.yaml's 512 MB API limit
    icc_bytes = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()

    fixtures: list[tuple[str, MediaKind, Path]] = []

    jpg_24m = tmp_path / "cover_24m.jpg"
    with Image.new("RGB", (6000, 4000), (40, 110, 190)) as img:
        img.save(jpg_24m, format="JPEG", quality=85)
    fixtures.append(("cover_24m_jpeg_x3", MediaKind.COVER, jpg_24m))

    png_24m = tmp_path / "cover_24m_rgba_icc.png"
    with Image.new("RGBA", (6000, 4000), (30, 140, 210, 180)) as img:
        img.save(png_24m, format="PNG", icc_profile=icc_bytes, compress_level=1)
    fixtures.append(("cover_24m_rgba_png_icc_x3", MediaKind.COVER, png_24m))

    webp_24m = tmp_path / "cover_24m_rgba_icc.webp"
    with Image.new("RGBA", (6000, 4000), (30, 140, 210, 180)) as img:
        img.save(webp_24m, format="WEBP", quality=85, icc_profile=icc_bytes)
    fixtures.append(("cover_24m_rgba_webp_icc_x3", MediaKind.COVER, webp_24m))

    banner_16m = tmp_path / "banner_16m_rgba_icc.png"
    with Image.new("RGBA", (4000, 4000), (30, 140, 210, 180)) as img:
        img.save(banner_16m, format="PNG", icc_profile=icc_bytes, compress_level=1)
    fixtures.append(("banner_16m_rgba_png_icc_x3", MediaKind.BANNER, banner_16m))

    avatar_12m = tmp_path / "avatar_12m_rgba_icc.png"
    with Image.new("RGBA", (4000, 3000), (30, 140, 210, 180)) as img:
        img.save(avatar_12m, format="PNG", icc_profile=icc_bytes, compress_level=1)
    fixtures.append(("avatar_12m_rgba_png_icc_x3", MediaKind.AVATAR, avatar_12m))

    worker_file = tmp_path / "measure_rss.py"
    worker_file.write_text(_MEMORY_WORKER_SCRIPT, encoding="utf-8")

    for label, kind, path in fixtures:
        proc = subprocess.run(
            [sys.executable, str(worker_file), kind.value, str(path), "3"],
            capture_output=True,
            text=True,
            check=True,
            env=os.environ.copy(),
        )
        result = json.loads(proc.stdout.strip().splitlines()[-1])
        peak_bytes = int(result["peak_bytes"])
        assert len(result["outputs"]) == 3 and all(size > 0 for size in result["outputs"])
        assert peak_bytes < rss_limit_bytes, (
            f"{label} peak RSS {peak_bytes / 1_000_000:.1f} MB exceeded 450 MB limit"
        )
