import math
import os
import subprocess
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SAMPLE_ROOT = PROJECT_ROOT / "sample-videos"
FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

WIDTH, HEIGHT = 960, 540
FPS = 24
DURATION_SEC = 8


def load_font(size: int, bold: bool = False):
    candidates = [
        r"C:\Windows\Fonts\msyhbd.ttc" if bold else r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\simsun.ttc",
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def make_gradient_bg(w: int, h: int, c1, c2, accent, phase: float = 0.0) -> Image.Image:
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, w, dtype=np.float32)[None, :]

    # Diagonal atmospheric gradient
    mix = np.clip(0.65 * y + 0.35 * x, 0.0, 1.0)
    base = np.zeros((h, w, 3), dtype=np.float32)
    for ch in range(3):
        base[:, :, ch] = c1[ch] * (1.0 - mix) + c2[ch] * mix

    # Soft moving projector spotlight / bokeh orb
    cx = 0.68 + 0.14 * math.sin(phase)
    cy = 0.34 + 0.10 * math.cos(phase * 0.8)
    dist2 = ((x - cx) * (w / h)) ** 2 + (y - cy) ** 2
    glow = np.exp(-dist2 * 3.8) * 0.45
    for ch in range(3):
        base[:, :, ch] = np.clip(base[:, :, ch] + accent[ch] * glow, 0, 255)

    # Secondary subtle orb
    cx2 = 0.24 + 0.10 * math.cos(phase * 0.7)
    cy2 = 0.72 + 0.08 * math.sin(phase * 1.1)
    dist2_b = ((x - cx2) * (w / h)) ** 2 + (y - cy2) ** 2
    glow2 = np.exp(-dist2_b * 5.2) * 0.24
    for ch in range(3):
        base[:, :, ch] = np.clip(base[:, :, ch] + accent[ch] * glow2, 0, 255)

    return Image.fromarray(base.astype(np.uint8), mode="RGB")


def generate_poster(out_path: Path, series_title: str, subtitle: str, palette, motif: str):
    w, h = 1280, 720
    c1, c2, accent = palette
    img = make_gradient_bg(w, h, c1, c2, accent, phase=0.8)
    draw = ImageDraw.Draw(img, "RGBA")

    # Geometric cinema motif
    if motif == "orbit":
        cx, cy = int(w * 0.74), int(h * 0.46)
        for r, alpha in [(240, 35), (170, 55), (105, 80)]:
            draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(*accent, alpha), width=2)
        draw.ellipse((cx - 46, cy - 46, cx + 46, cy + 46), fill=(*accent, 210))
        # Subtle stars
        rng = np.random.default_rng(42)
        for _ in range(90):
            sx = int(rng.integers(20, w - 20))
            sy = int(rng.integers(20, h - 20))
            sr = int(rng.integers(1, 3))
            draw.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(255, 255, 255, int(rng.integers(50, 180))))
    elif motif == "lantern":
        # Warm glowing lantern silhouettes
        for lx, ly, lr in [(w * 0.76, h * 0.36, 78), (w * 0.62, h * 0.44, 52), (w * 0.87, h * 0.48, 44)]:
            draw.ellipse((lx - lr * 1.6, ly - lr * 1.6, lx + lr * 1.6, ly + lr * 1.6), fill=(*accent, 34))
            draw.rounded_rectangle((lx - lr * 0.75, ly - lr, lx + lr * 0.75, ly + lr), radius=int(lr * 0.48), fill=(*accent, 195))
            draw.line((lx, 0, lx, ly - lr), fill=(255, 240, 210, 90), width=2)

    # Bottom cinematic vignette
    for row in range(h // 2, h):
        a = int(175 * ((row - h // 2) / (h // 2)) ** 1.4)
        draw.line((0, row, w, row), fill=(8, 9, 12, a))

    font_title = load_font(68, bold=True)
    font_sub = load_font(30, bold=False)

    draw.text((76, h - 205), series_title, font=font_title, fill=(246, 247, 250, 255))
    draw.text((78, h - 116), subtitle, font=font_sub, fill=(224, 228, 236, 215))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(out_path, "JPEG", quality=90)


def generate_wav(wav_path: Path, base_freq: float, duration: float):
    sample_rate = 44100
    n_samples = int(sample_rate * duration)
    t = np.linspace(0, duration, n_samples, endpoint=False, dtype=np.float32)

    # Soft pentatonic ambient chord pad with gentle pulse
    freqs = [base_freq, base_freq * 1.25, base_freq * 1.5, base_freq * 2.0]
    signal = np.zeros(n_samples, dtype=np.float32)
    for idx, f in enumerate(freqs):
        env = 0.5 + 0.5 * np.sin(2 * math.pi * (0.18 + idx * 0.07) * t + idx)
        signal += (0.18 / (idx + 1)) * env * np.sin(2 * math.pi * f * t)

    # Smooth fade-in and fade-out (0.6s)
    fade = int(sample_rate * 0.6)
    signal[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
    signal[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)

    pcm = np.clip(signal * 32767 * 0.55, -32767, 32767).astype(np.int16)
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def generate_mp4(out_path: Path, series_title: str, ep_label: str, ep_title: str, palette, ep_idx: int):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    c1, c2, accent = palette
    wav_path = out_path.with_suffix(".tmp.wav")
    base_freq = 220.0 * (2 ** ((ep_idx % 7) * 2 / 12.0))
    generate_wav(wav_path, base_freq, DURATION_SEC)

    font_series = load_font(30, bold=False)
    font_ep_num = load_font(62, bold=True)
    font_ep_title = load_font(36, bold=True)
    font_meta = load_font(22, bold=False)

    cmd = [
        FFMPEG_EXE,
        "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-s", f"{WIDTH}x{HEIGHT}",
        "-pix_fmt", "rgb24",
        "-r", str(FPS),
        "-i", "-",
        "-i", str(wav_path),
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "24",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-c:a", "aac",
        "-b:a", "96k",
        "-shortest",
        str(out_path),
    ]

    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    total_frames = FPS * DURATION_SEC
    for frame_idx in range(total_frames):
        progress = frame_idx / max(1, total_frames - 1)
        sec = frame_idx / FPS
        phase = progress * math.pi * 2.0 + ep_idx * 0.7

        img = make_gradient_bg(WIDTH, HEIGHT, c1, c2, accent, phase=phase)
        draw = ImageDraw.Draw(img, "RGBA")

        # Subtle kinetic cinema lines
        cx = int(WIDTH * (0.72 + 0.06 * math.sin(phase)))
        cy = int(HEIGHT * (0.44 + 0.05 * math.cos(phase)))
        r = 128 + int(10 * math.sin(phase * 2))
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(*accent, 95), width=2)
        draw.ellipse((cx - r // 2, cy - r // 2, cx + r // 2, cy + r // 2), outline=(255, 255, 255, 45), width=1)

        # Animated orbital dot
        dot_x = cx + int(r * math.cos(phase * 1.5))
        dot_y = cy + int(r * math.sin(phase * 1.5))
        draw.ellipse((dot_x - 6, dot_y - 6, dot_x + 6, dot_y + 6), fill=(*accent, 235))

        # Left cinema frame guide bar
        draw.rectangle((64, 136, 70, 356), fill=(*accent, 220))

        draw.text((92, 136), series_title, font=font_series, fill=(215, 220, 232, 220))
        draw.text((92, 188), ep_label, font=font_ep_num, fill=(250, 250, 252, 255))
        draw.text((92, 278), ep_title, font=font_ep_title, fill=(*accent, 255))

        time_str = f"00:{int(sec):02d} / 00:{DURATION_SEC:02d}   ·   1080p 局域网演示片源"
        draw.text((92, 336), time_str, font=font_meta, fill=(180, 186, 200, 210))

        # Bottom live timeline bar inside video
        bar_x1, bar_x2, bar_y = 64, WIDTH - 64, HEIGHT - 54
        draw.rounded_rectangle((bar_x1, bar_y, bar_x2, bar_y + 6), radius=3, fill=(255, 255, 255, 42))
        fill_x = bar_x1 + int((bar_x2 - bar_x1) * progress)
        if fill_x > bar_x1:
            draw.rounded_rectangle((bar_x1, bar_y, fill_x, bar_y + 6), radius=3, fill=(*accent, 235))

        proc.stdin.write(img.tobytes())

    proc.stdin.close()
    ret = proc.wait()
    if wav_path.exists():
        wav_path.unlink()
    if ret != 0:
        raise RuntimeError(f"ffmpeg failed for {out_path} with exit code {ret}")


def main():
    SAMPLE_ROOT.mkdir(parents=True, exist_ok=True)

    catalog = [
        {
            "folder": "电视剧A - 星际漫游记",
            "poster_sub": "6 集全 · 科幻冒险剧集示例",
            "motif": "orbit",
            "palette": ((16, 28, 56), (9, 12, 20), (229, 169, 60)),
            "episodes": [
                ("第01集 启程信号.mp4", "第 1 集", "启程信号"),
                ("第02集 轨道跃迁.mp4", "第 2 集", "轨道跃迁"),
                ("第03集 沉默星港.mp4", "第 3 集", "沉默星港"),
                ("第04集 蓝移脉冲.mp4", "第 4 集", "蓝移脉冲"),
                ("第05集 漫长白夜.mp4", "第 5 集", "漫长白夜"),
                ("第06集 归航之光.mp4", "第 6 集", "归航之光"),
            ],
        },
        {
            "folder": "深夜食堂",
            "poster_sub": "4 集全 · 暖心治愈短剧示例",
            "motif": "lantern",
            "palette": ((46, 26, 18), (15, 11, 10), (240, 168, 72)),
            "episodes": [
                ("E01 酱油拉面.mp4", "第 1 集", "酱油拉面"),
                ("E02 玉子烧.mp4", "第 2 集", "玉子烧"),
                ("E03 茶泡饭.mp4", "第 3 集", "茶泡饭"),
                ("E04 炸猪排盖饭.mp4", "第 4 集", "炸猪排盖饭"),
            ],
        },
        {
            "folder": "自然奇观纪录片",
            "poster_sub": None,  # Intentionally no poster.jpg to showcase auto frame capture
            "motif": None,
            "palette": ((14, 48, 44), (10, 18, 28), (76, 204, 168)),
            "episodes": [
                ("01 冰岛极光.mp4", "第 1 集", "冰岛极光"),
                ("02 深海珊瑚.mp4", "第 2 集", "深海珊瑚"),
                ("03 高原星空.mp4", "第 3 集", "高原星空"),
            ],
        },
        {
            "folder": "旅行日记",
            "poster_sub": None,
            "motif": None,
            "palette": ((32, 24, 52), (14, 16, 26), (112, 168, 244)),
            "episodes": [
                ("第一季/01 川西雪山.mp4", "第一季 · 第 1 集", "川西雪山"),
                ("第一季/02 青海湖日落.mp4", "第一季 · 第 2 集", "青海湖日落"),
                ("第二季/01 洱海清晨.mp4", "第二季 · 第 1 集", "洱海清晨"),
                ("第二季/02 丽江古城.mp4", "第二季 · 第 2 集", "丽江古城"),
            ],
        },
    ]

    total = sum(len(s["episodes"]) for s in catalog)
    done = 0
    for series in catalog:
        folder_dir = SAMPLE_ROOT / series["folder"]
        if series["poster_sub"]:
            generate_poster(
                folder_dir / "poster.jpg",
                series["folder"],
                series["poster_sub"],
                series["palette"],
                series["motif"],
            )
        for idx, (rel_file, ep_label, ep_title) in enumerate(series["episodes"]):
            out_mp4 = folder_dir / rel_file
            generate_mp4(out_mp4, series["folder"], ep_label, ep_title, series["palette"], idx)
            done += 1
            print(f"[{done}/{total}] Generated {series['folder']}/{rel_file}", flush=True)

    # Add a sample Chinese .srt subtitle file for Episode 1 of 电视剧A
    srt_path = SAMPLE_ROOT / "电视剧A - 星际漫游记" / "第01集 启程信号.srt"
    srt_content = (
        "1\n"
        "00:00:00,400 --> 00:00:03,800\n"
        "欢迎来到映室局域网家庭影院，这是自动加载的外挂中文字幕。\n\n"
        "2\n"
        "00:00:04,000 --> 00:00:07,600\n"
        "点选右侧 1 至 6 集即可切换剧集，支持全屋手机、平板扫码观看。\n"
    )
    srt_path.write_text(srt_content, encoding="utf-8")
    print("Done generating demo library and subtitles!")


if __name__ == "__main__":
    main()
