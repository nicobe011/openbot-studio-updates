#!/usr/bin/env python3
"""Regenerate build/icon-studio.ico from build/icon-studio.png (1600x1600).

Classic Windows ICO layout for maximum NSIS/rcedit/Explorer compatibility:
BMP/DIB entries (32bpp BGRA + AND mask) for 16/24/32/48/64/128 and a
PNG-compressed entry for 256. Directory entries carry planes=1, bpp=32.

electron-builder rejects a win.icon ICO whose largest entry is < 256px
("Icon must be at least 256x256 pixels, provided: 48x48") and NSIS rejects
a PNG installerIcon outright, so win.icon + nsis installer/uninstaller
icons all point at this file. If the icon travels to CI as base64, re-encode
it from the regenerated file -- a stale .b64 is what produced the 48x48 error.

Requires Pillow (python3 -m pip install pillow). Run from the repo root:
    python3 scripts/generate-studio-icon.py
"""

import io
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "build" / "icon-studio.png"
TARGET = ROOT / "build" / "icon-studio.ico"
SIZES = [16, 24, 32, 48, 64, 128, 256]


def dib_entry(image: Image.Image) -> bytes:
    """BITMAPINFOHEADER + bottom-up BGRA XOR mask + 1bpp AND mask."""
    size = image.width
    rgba = image.tobytes()  # top-down RGBA
    xor = bytearray()
    for y in range(size - 1, -1, -1):
        row = rgba[y * size * 4 : (y + 1) * size * 4]
        for x in range(size):
            r, g, b, a = row[x * 4 : x * 4 + 4]
            xor += bytes((b, g, r, a))
    mask_row_bytes = ((size + 31) // 32) * 4
    and_mask = bytearray()
    for y in range(size - 1, -1, -1):
        bits = bytearray(mask_row_bytes)
        for x in range(size):
            if rgba[(y * size + x) * 4 + 3] < 128:
                bits[x // 8] |= 0x80 >> (x % 8)
        and_mask += bits
    header = struct.pack(
        "<IiiHHIIiiII",
        40,  # biSize
        size,  # biWidth
        size * 2,  # biHeight (XOR + AND masks)
        1,  # biPlanes
        32,  # biBitCount
        0,  # biCompression = BI_RGB
        len(xor) + len(and_mask),  # biSizeImage
        0,
        0,
        0,
        0,
    )
    return header + bytes(xor) + bytes(and_mask)


def png_entry(image: Image.Image) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def build_ico(source: Image.Image) -> bytes:
    entries = []
    for size in SIZES:
        resized = source.resize((size, size), Image.LANCZOS)
        payload = png_entry(resized) if size == 256 else dib_entry(resized)
        entries.append((size, payload))
    offset = 6 + 16 * len(entries)
    directory = struct.pack("<HHH", 0, 1, len(entries))
    body = bytearray()
    for size, payload in entries:
        directory += struct.pack(
            "<BBBBHHII",
            size % 256,  # 0 means 256
            size % 256,
            0,  # palette colors
            0,  # reserved
            1,  # planes
            32,  # bits per pixel
            len(payload),
            offset,
        )
        body += payload
        offset += len(payload)
    return directory + bytes(body)


def validate(data: bytes) -> list[str]:
    reserved, kind, count = struct.unpack("<HHH", data[:6])
    assert (reserved, kind) == (0, 1), "not an ICO file"
    assert count == len(SIZES), f"expected {len(SIZES)} entries, got {count}"
    lines = []
    for i, expected in enumerate(SIZES):
        w, h, _colors, _res, planes, bpp, size, offset = struct.unpack(
            "<BBBBHHII", data[6 + i * 16 : 6 + (i + 1) * 16]
        )
        assert (w or 256, h or 256) == (expected, expected), f"entry {i} size"
        assert (planes, bpp) == (1, 32), f"entry {i} planes/bpp"
        payload = data[offset : offset + size]
        assert len(payload) == size and offset + size <= len(data)
        if expected == 256:
            assert payload[:8] == b"\x89PNG\r\n\x1a\n", "256 entry must be PNG"
            pw, ph = struct.unpack(">II", payload[16:24])
            assert (pw, ph) == (256, 256)
            kind_name = "PNG"
        else:
            header_size, bw, bh, bplanes, bbpp = struct.unpack("<IiiHH", payload[:16])
            assert header_size == 40 and (bw, bh) == (expected, expected * 2)
            assert (bplanes, bbpp) == (1, 32)
            kind_name = "BMP/DIB"
        lines.append(f"  {expected}x{expected} {kind_name} planes=1 bpp=32 bytes={size}")
    return lines


def main() -> int:
    source = Image.open(SOURCE).convert("RGBA")
    if source.width != source.height or source.width < 256:
        print(f"source must be square and >=256px, got {source.size}", file=sys.stderr)
        return 1
    data = build_ico(source)
    lines = validate(data)
    TARGET.write_bytes(data)
    print(f"{TARGET.relative_to(ROOT)}: {len(data)} bytes from {SOURCE.name} {source.size}")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
