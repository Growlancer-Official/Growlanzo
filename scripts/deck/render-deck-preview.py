#!/usr/bin/env python3
"""Render the built deck to PNG previews (no LibreOffice needed).

Reads pitch-deck/Growlanzo-Investor-Pitch-Deck.pptx with python-pptx and draws
each shape with Pillow, so the previews use the real geometry of the file.

Run: python3 scripts/deck/render-deck-preview.py
Out: pitch-deck/slides/slide-01.png ... slide-15.png
"""
import os
import matplotlib
from PIL import Image, ImageDraw, ImageFont
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.enum.text import PP_ALIGN

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PPTX = os.path.join(ROOT, "pitch-deck", "Growlanzo-Investor-Pitch-Deck.pptx")
OUT = os.path.join(ROOT, "pitch-deck", "slides")
FONT_DIR = os.path.join(os.path.dirname(matplotlib.__file__), "mpl-data", "fonts", "ttf")
PPI = int(os.environ.get("DECK_PPI", "100"))
EMU = 914400


def px(v):
    return int(round(v / EMU * PPI))


def font(size_pt, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(os.path.join(FONT_DIR, name), max(6, int(round(size_pt * PPI / 72))))


def rgb(color):
    try:
        return (color[0], color[1], color[2])
    except Exception:
        return (255, 255, 255)


def wrap(draw, text, fnt, max_w):
    lines = []
    for para in text.split("\n"):
        words = para.split(" ")
        line = ""
        for w in words:
            cand = (line + " " + w).strip()
            if draw.textlength(cand, font=fnt) <= max_w or not line:
                line = cand
            else:
                lines.append(line)
                line = w
        lines.append(line)
    return lines


def draw_text(draw, shp):
    tf = shp.text_frame
    x, y = px(shp.left), px(shp.top)
    w = px(shp.width)
    for para in tf.paragraphs:
        runs = [r for r in para.runs if r.text]
        if not runs:
            continue
        run = runs[0]
        size = run.font.size.pt if run.font.size else 18
        bold = bool(run.font.bold)
        color = rgb(run.font.color.rgb) if run.font.color and run.font.color.type is not None else (255, 255, 255)
        fnt = font(size, bold)
        spacing = para.line_spacing if isinstance(para.line_spacing, (int, float)) else 1.0
        line_h = size * PPI / 72 * 1.22 * spacing
        text = "".join(r.text for r in runs)
        for line in wrap(draw, text, fnt, w):
            tw = draw.textlength(line, font=fnt)
            tx = x
            if para.alignment == PP_ALIGN.CENTER:
                tx = x + (w - tw) / 2
            elif para.alignment == PP_ALIGN.RIGHT:
                tx = x + w - tw
            draw.text((tx, y), line, font=fnt, fill=color)
            y += line_h


def main():
    prs = Presentation(PPTX)
    W, H = px(prs.slide_width), px(prs.slide_height)
    os.makedirs(OUT, exist_ok=True)
    for i, slide in enumerate(prs.slides, 1):
        img = Image.new("RGB", (W, H), (6, 35, 26))
        draw = ImageDraw.Draw(img)
        for shp in slide.shapes:
            st = shp.shape_type
            if st == MSO_SHAPE_TYPE.PICTURE:
                pic = Image.open(shp.image.blob and __import__("io").BytesIO(shp.image.blob))
                pic = pic.convert("RGB").resize((px(shp.width), px(shp.height)), Image.LANCZOS)
                img.paste(pic, (px(shp.left), px(shp.top)))
            elif st == MSO_SHAPE_TYPE.AUTO_SHAPE:
                x, y = px(shp.left), px(shp.top)
                w, h = px(shp.width), px(shp.height)
                try:
                    fill = rgb(shp.fill.fore_color.rgb) if shp.fill.type == 1 else None
                except Exception:
                    fill = None
                if fill is None:
                    continue
                name = (shp.name or "").lower()
                if "oval" in name:
                    draw.ellipse([x, y, x + w, y + h], fill=fill)
                elif "rounded" in name:
                    draw.rounded_rectangle([x, y, x + w, y + h], radius=8, fill=fill)
                else:
                    draw.rectangle([x, y, x + w, y + h], fill=fill)
            elif shp.has_text_frame and shp.text_frame.text.strip():
                draw_text(draw, shp)
        path = os.path.join(OUT, f"slide-{i:02d}.png")
        img.save(path)
        print("wrote", os.path.basename(path))


if __name__ == "__main__":
    main()
