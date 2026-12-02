"""Turn the page recording's frames (video_page.mjs) into the README preview and, with ffmpeg, the MP4.

Chrome's screencast sends a frame only when the screen changes, at uneven times. Both outputs are
resampled to a steady rate, SPEED times faster than recorded: each output frame shows the last
screencast frame at or before its time.

- docs/media/st-augustine-web.webp: animated WebP, 1280 px wide, 12 fps (Pillow, no ffmpeg needed)
- docs/media/st-augustine-web.mp4: H.264, 1920x1080, 30 fps, when ffmpeg is on PATH or set in FFMPEG

Run from the repo root after video_page.mjs: .venv/bin/python scripts/covers/frames_to_media.py
"""

import bisect
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

SRC = Path("outputs/covers/video_page")
WEBP = Path("docs/media/st-augustine-web.webp")
MP4 = WEBP.with_suffix(".mp4")
WEBP_FPS, WEBP_W, MP4_FPS = 12, 1280, 30
SPEED = 1.35  # played a little faster than recorded, as video_web.py did: the waits read as pauses, not as stalls


def schedule(times, fps):
    """Index of the frame on screen at each tick of a steady clock."""
    n = int(times[-1] * fps) + 1
    return [max(0, bisect.bisect_right(times, k / fps) - 1) for k in range(n)]


def main() -> None:
    meta = json.loads((SRC / "frames.json").read_text())
    times = [t / SPEED for t in meta["times"]]
    files = sorted(SRC.glob("*.jpg"))
    assert len(files) == len(times), (len(files), len(times))

    picks = schedule(times, WEBP_FPS)
    cache, out = {}, []
    for k in picks:
        if k not in cache:
            im = Image.open(files[k]).convert("RGB")
            cache[k] = im.resize((WEBP_W, round(im.height * WEBP_W / im.width)), Image.LANCZOS)
        out.append(cache[k])
    out[0].save(
        WEBP, save_all=True, append_images=out[1:], duration=round(1000 / WEBP_FPS), loop=0, quality=55, method=5
    )
    print(f"{WEBP}: {len(out)} frames, {WEBP.stat().st_size / 1e6:.1f} MB")

    ffmpeg = os.environ.get("FFMPEG") or shutil.which("ffmpeg")
    if not ffmpeg:
        print("ffmpeg not found (set FFMPEG or install it): the MP4 was not rebuilt")
        return
    with tempfile.TemporaryDirectory() as tmp:
        for i, k in enumerate(schedule(times, MP4_FPS)):
            os.link(files[k], Path(tmp) / f"{i:05d}.jpg")
        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-framerate", str(MP4_FPS), "-i", f"{tmp}/%05d.jpg",
             "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "slow",
             "-movflags", "+faststart", str(MP4)],
            check=True,
        )  # fmt: skip
    print(f"{MP4}: {MP4.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
