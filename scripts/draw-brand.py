"""Draw the Voice Me mark and app icon. Requires Pillow."""
from pathlib import Path

from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parents[1] / "assets"
RESAMPLE = Image.Resampling.LANCZOS
SIGNAL = [(230, 431), (312, 431), (455, 644), (592, 370), (693, 506), (784, 506)]


def signal(size: int, inset: int, color: tuple[int, ...]) -> Image.Image:
    """Round the corners of the V-shaped waveform with the stroke radius."""
    image = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(image)
    scale = (size - 2 * inset) / 560
    points = [
        (round((x - 220) * scale + inset), round((y - 507) * scale + size / 2))
        for x, y in SIGNAL
    ]
    width = round(61 * scale)
    radius = width / 2
    draw.line(points, fill=color, width=width, joint="curve")
    for x, y in points:
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=color)
    return image


def app_icon() -> Image.Image:
    size = 1024
    tile = Image.new("RGBA", (size, size))
    gradient = ImageDraw.Draw(tile)
    stops = ((52, 118, 214), (28, 62, 128), (14, 28, 58))
    for y in range(size):
        position = y / (size - 1) * 2
        index = min(1, int(position))
        t = position - index
        rgb = tuple(round(a + (b - a) * t) for a, b in zip(stops[index], stops[index + 1]))
        gradient.line([(0, y), (size, y)], fill=rgb + (255,))

    texture = Image.new("RGBA", (size, size))
    draw = ImageDraw.Draw(texture)
    draw.rounded_rectangle((108, 108, 916, 916), radius=188, outline=(176, 208, 255, 98), width=4)
    draw.rounded_rectangle((119, 119, 905, 905), radius=177, outline=(214, 232, 255, 35), width=2)

    alpha = Image.new("L", (size, size))
    ImageDraw.Draw(alpha).rounded_rectangle((108, 108, 916, 916), radius=188, fill=255)
    tile.putalpha(alpha)
    tile.alpha_composite(texture)
    tile.alpha_composite(signal(size, 246, (240, 247, 255, 255)))
    return tile


ASSETS.mkdir(exist_ok=True)
icon = app_icon()
icon.save(ASSETS / "voice-me-logo.png")
# Crop away the macOS Dock padding when using the mark in an app header.
icon.crop((106, 106, 918, 918)).resize((144, 144), RESAMPLE).save(ASSETS / "voice-me-mark.png")
signal(144, 22, (0, 0, 0, 255)).resize((36, 36), RESAMPLE).save(ASSETS / "voice-me-tray@2x.png")
icon.save(ASSETS / "VoiceMe.icns")
