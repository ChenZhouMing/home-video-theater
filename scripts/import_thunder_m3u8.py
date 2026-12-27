"""
Losslessly remux Thunder-downloaded HLS (.m3u8 folder) TV episodes into clean .mp4 files
inside a dedicated series folder so every browser & device on the LAN can stream and seek smoothly.
"""
import re
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg

FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()
DEFAULT_DST_ROOT = Path(__file__).resolve().parent.parent / "sample-videos"


def extract_ep_number(folder_name: str):
    m = re.search(r"第\s*(\d{1,4})\s*[集话期]", folder_name)
    if m:
        return int(m.group(1))
    m = re.search(r"(?:EP|E)\s*(\d{1,4})", folder_name, re.IGNORECASE)
    if m:
        return int(m.group(1))
    return None


def remux_m3u8_to_mp4(m3u8_dir: Path, out_mp4: Path):
    playlist = m3u8_dir / "index.m3u8"
    if not playlist.exists():
        raise FileNotFoundError(f"Missing index.m3u8 in {m3u8_dir}")

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    tmp_mp4 = out_mp4.with_suffix(".tmp.mp4")
    if tmp_mp4.exists():
        tmp_mp4.unlink()

    # Use -fflags +genpts to cleanly bridge HLS #EXT-X-DISCONTINUITY timestamp resets
    cmd = [
        FFMPEG_EXE,
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-fflags", "+genpts",
        "-allowed_extensions", "ALL",
        "-i", str(playlist),
        "-c", "copy",
        "-bsf:a", "aac_adtstoasc",
        "-movflags", "+faststart",
        str(tmp_mp4),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore")
    if res.returncode != 0:
        if tmp_mp4.exists():
            tmp_mp4.unlink()
        raise RuntimeError(f"ffmpeg remux failed for {m3u8_dir.name}: {res.stderr.strip()}")

    if out_mp4.exists():
        out_mp4.unlink()
    tmp_mp4.rename(out_mp4)


def extract_poster(video_mp4: Path, out_poster: Path):
    # Grab a clean 16:9 drama still at 04:30 (past opening title sequence)
    cmd = [
        FFMPEG_EXE,
        "-y",
        "-hide_banner",
        "-loglevel", "error",
        "-ss", "00:04:30",
        "-i", str(video_mp4),
        "-frames:v", "1",
        "-q:v", "3",
        str(out_poster),
    ]
    subprocess.run(cmd, capture_output=True)


def main():
    if len(sys.argv) < 3:
        print("Usage: python import_thunder_m3u8.py <keyword> <src_dir> [dst_dir]")
        print("Example: python import_thunder_m3u8.py MyDrama ./downloads ./sample-videos/MyDrama")
        sys.exit(1)

    keyword = sys.argv[1]
    src_dir = Path(sys.argv[2])
    dst_dir = Path(sys.argv[3]) if len(sys.argv) > 3 else (DEFAULT_DST_ROOT / keyword)

    candidates = [
        d for d in sorted(src_dir.iterdir())
        if d.is_dir() and keyword in d.name and (d / "index.m3u8").exists()
    ]
    if not candidates:
        print(f"No Thunder .m3u8 folders matching '{keyword}' found in {src_dir}")
        sys.exit(1)

    dst_dir.mkdir(parents=True, exist_ok=True)
    generated = []

    for idx, folder in enumerate(candidates, start=1):
        ep_num = extract_ep_number(folder.name)
        ep_filename = f"第{ep_num:02d}集.mp4" if ep_num is not None else f"第{idx:02d}集.mp4"
        out_mp4 = dst_dir / ep_filename
        print(f"[{idx}/{len(candidates)}] Merging {folder.name} -> {out_mp4.name} ...", flush=True)
        remux_m3u8_to_mp4(folder, out_mp4)
        size_mb = out_mp4.stat().st_size / (1024 * 1024)
        print(f"    OK: {out_mp4.name} ({size_mb:.1f} MB)", flush=True)
        generated.append(out_mp4)

    # Extract a crisp poster frame from the first imported episode if no poster exists yet
    poster_path = dst_dir / "poster.jpg"
    if generated and not poster_path.exists():
        extract_poster(generated[0], poster_path)
        if poster_path.exists():
            print(f"Extracted cover poster: {poster_path.name} ({poster_path.stat().st_size // 1024} KB)")

    print(f"All {len(generated)} episodes ready in {dst_dir}")


if __name__ == "__main__":
    main()
