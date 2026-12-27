"""Generate crisp Obsidian + Cinema Gold Android TV banner (320x180) and launcher icons."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent / "android-tv" / "res"

BG = (10, 11, 14, 255)
SURFACE = (20, 23, 32, 255)
GOLD = (229, 169, 60, 255)
WHITE = (243, 244, 247, 255)
MUTED = (161, 167, 181, 255)


def load_font(size: int, bold: bool = False):
    for p in [
        r"C:\Windows\Fonts\msyhbd.ttc" if bold else r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
    ]:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size=size)
            except Exception:
                pass
    return ImageFont.load_default()


def draw_icon(size: int, out_path: Path):
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)

    margin = int(size * 0.12)
    radius = int(size * 0.22)
    stroke = max(3, int(size * 0.065))

    draw.rounded_rectangle(
        (margin, margin, size - margin, size - margin),
        radius=radius,
        fill=SURFACE,
        outline=GOLD,
        width=stroke,
    )

    # Play triangle centered optically
    cx, cy = size * 0.52, size * 0.5
    r = size * 0.21
    tri = [
        (cx - r * 0.72, cy - r * 0.88),
        (cx + r * 0.95, cy),
        (cx - r * 0.72, cy + r * 0.88),
    ]
    draw.polygon(tri, fill=GOLD)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "PNG")


def draw_tv_banner(out_path: Path):
    w, h = 320, 180
    img = Image.new("RGBA", (w, h), BG)
    draw = ImageDraw.Draw(img)

    # Subtle ambient frame
    draw.rounded_rectangle((10, 10, w - 10, h - 10), radius=18, fill=SURFACE, outline=(255, 255, 255, 22), width=2)

    # Left aperture mark
    ix, iy, isz = 36, 52, 76
    draw.rounded_rectangle((ix, iy, ix + isz, iy + isz), radius=18, fill=BG, outline=GOLD, width=5)
    cx, cy, r = ix + isz * 0.53, iy + isz * 0.5, isz * 0.23
    draw.polygon([(cx - r * 0.7, cy - r * 0.9), (cx + r * 0.95, cy), (cx - r * 0.7, cy + r * 0.9)], fill=GOLD)

    # Text
    font_title = load_font(34, bold=True)
    font_sub = load_font(15, bold=False)
    draw.text((130, 56), "映室 TV", font=font_title, fill=WHITE)
    draw.text((132, 103), "局域网家庭影院", font=font_sub, fill=MUTED)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, "PNG")


def main():
    draw_tv_banner(ROOT / "drawable" / "tv_banner.png")
    draw_icon(72, ROOT / "mipmap-hdpi" / "ic_launcher.png")
    draw_icon(96, ROOT / "mipmap-xhdpi" / "ic_launcher.png")
    draw_icon(144, ROOT / "mipmap-xxhdpi" / "ic_launcher.png")
    draw_icon(192, ROOT / "mipmap-xxxhdpi" / "ic_launcher.png")
    print("Generated Android TV banner and launcher icons!")


if __name__ == "__main__":
    main()
