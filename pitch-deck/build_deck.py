#!/usr/bin/env python3
"""Build the Growlanzo pre-seed pitch deck PDF (16:9, 17 slides)."""
from __future__ import annotations

import io
import math
from pathlib import Path

from PIL import Image
from reportlab.lib.colors import HexColor, Color
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "assets"
PRODUCT = ASSETS / "product"
OUT = ROOT / "Growlanzo-Pitch-Deck-2026.pdf"
W, H = 960, 540
TOTAL = 17

# ---------- palette ----------
INK = HexColor("#0A130E")
INK_2 = HexColor("#0F1D15")
CARD_DARK = HexColor("#11241A")
DEEP = HexColor("#0E3522")
GREEN = HexColor("#14861F")
GREEN_BRIGHT = HexColor("#24BA35")
FOREST = HexColor("#0F6B2E")
LIME = HexColor("#B9F36B")
LIME_2 = HexColor("#DDF7C2")
MINT = HexColor("#EAF5EA")
MINT_2 = HexColor("#F1F8EF")
CREAM = HexColor("#FBFCF9")
WHITE = HexColor("#FFFFFF")
SOFT = HexColor("#5F6E66")
MUTED = HexColor("#8B978F")
LINE = HexColor("#DFE7DC")
LINE_DARK = HexColor("#294337")
GOLD = HexColor("#F1C75B")
TEAL = HexColor("#2E9D88")
SAGE = HexColor("#88DDA2")
RED = HexColor("#E26D5C")

# ---------- fonts ----------
FONTS = {
    "Jakarta": "PlusJakartaSans-Regular.ttf",
    "Jakarta-Med": "PlusJakartaSans-Medium.ttf",
    "Jakarta-Semi": "PlusJakartaSans-SemiBold.ttf",
    "Jakarta-Bold": "PlusJakartaSans-Bold.ttf",
    "Jakarta-XB": "PlusJakartaSans-ExtraBold.ttf",
    "Jakarta-It": "PlusJakartaSans-RegularItalic.ttf",
    "Jakarta-BoldIt": "PlusJakartaSans-BoldItalic.ttf",
}
for name, filename in FONTS.items():
    pdfmetrics.registerFont(TTFont(name, str(ASSETS / "fonts" / filename)))
pdfmetrics.registerFontFamily(
    "Jakarta", normal="Jakarta", bold="Jakarta-Bold", italic="Jakarta-It", boldItalic="Jakarta-BoldIt"
)

# ---------- low-level helpers ----------
def col(hex_str: str) -> Color:
    return HexColor(hex_str)


def round_rect(c, x, y, w, h, r=12, fill=None, stroke=None, sw=1, alpha=1.0):
    c.saveState()
    if fill is not None:
        c.setFillColor(fill)
        if alpha < 1:
            c.setFillAlpha(alpha)
    if stroke is not None:
        c.setStrokeColor(stroke)
        c.setLineWidth(sw)
        if alpha < 1:
            c.setStrokeAlpha(alpha)
    c.roundRect(x, y, w, h, r, fill=1 if fill is not None else 0, stroke=1 if stroke is not None else 0)
    c.restoreState()


def shadow(c, x, y, w, h, r=12, dy=-3, alpha=0.07, blur=0):
    for i in range(3):
        c.saveState()
        c.setFillColor(INK)
        c.setFillAlpha(alpha * (0.45 if i else 0.6))
        c.roundRect(x - i, y + dy - i, w + 2 * i, h + 2 * i, r + i, fill=1, stroke=0)
        c.restoreState()


def txt(c, x, y, s, font="Jakarta", size=11, color=INK, align="left", alpha=1.0):
    c.saveState()
    c.setFont(font, size)
    c.setFillColor(color)
    if alpha < 1:
        c.setFillAlpha(alpha)
    if align == "center":
        c.drawCentredString(x, y, s)
    elif align == "right":
        c.drawRightString(x, y, s)
    else:
        c.drawString(x, y, s)
    c.restoreState()


def fit_txt(c, x, y, s, font="Jakarta-XB", max_size=28, min_size=20, max_w=864, color=INK, align="left"):
    size = max_size
    while size > min_size and pdfmetrics.stringWidth(s, font, size) > max_w:
        size -= 0.5
    txt(c, x, y, s, font, size, color, align)
    return size


def para(c, x, y_top, w, text, size=10.5, leading=None, color=SOFT, font="Jakarta", align=TA_LEFT,
         space_after=0, left_indent=0, bullet_text=None, bullet_color=None, first_indent=0):
    leading = leading or size * 1.42
    style = ParagraphStyle(
        "p", fontName=font, fontSize=size, leading=leading, textColor=color, alignment=align,
        spaceAfter=space_after, leftIndent=left_indent, bulletIndent=0, firstLineIndent=first_indent,
    )
    if bullet_text:
        p = Paragraph(text, style, bulletText=bullet_text)
        if bullet_color is not None:
            p.bulletColor = bullet_color
    else:
        p = Paragraph(text, style)
    _, h = p.wrapOn(c, w, 2000)
    p.drawOn(c, x, y_top - h)
    return h


def arrow(c, x1, y1, x2, y2, color=GREEN, width=1.4, head=5):
    c.saveState()
    c.setStrokeColor(color)
    c.setFillColor(color)
    c.setLineWidth(width)
    c.setLineCap(1)
    c.line(x1, y1, x2, y2)
    ang = math.atan2(y2 - y1, x2 - x1)
    for a in (ang + math.radians(152), ang - math.radians(152)):
        c.line(x2, y2, x2 + head * math.cos(a), y2 + head * math.sin(a))
    c.restoreState()


def check(c, cx, cy, r=8, bg=GREEN, fg=WHITE):
    c.saveState()
    c.setFillColor(bg)
    c.circle(cx, cy, r, fill=1, stroke=0)
    c.setStrokeColor(fg)
    c.setLineWidth(1.7)
    c.setLineCap(1)
    c.setLineJoin(1)
    p = c.beginPath()
    p.moveTo(cx - r * 0.45, cy + r * 0.02)
    p.lineTo(cx - r * 0.08, cy - r * 0.36)
    p.lineTo(cx + r * 0.48, cy + r * 0.36)
    c.drawPath(p, stroke=1, fill=0)
    c.restoreState()


def pill(c, x, y, w, h, label, fill=LIME, color=INK, size=8.2, font="Jakarta-Bold", stroke=None, align="center"):
    round_rect(c, x, y, w, h, h / 2, fill=fill, stroke=stroke, sw=1)
    txt(c, x + w / 2 if align == "center" else x + 12, y + (h - size) / 2 + 1.3, label, font, size, color, align)


def logo(c, dark=False, x=48, y=504, h=22):
    p = ASSETS / ("growlanzo-wordmark-inverse.png" if dark else "growlanzo-wordmark.png")
    w = h * (480 / 94)
    c.drawImage(str(p), x, y, width=w, height=h, mask="auto")


def full_logo(c, x, y, w, dark=True):
    p = ASSETS / ("growlanzo-full-inverse.png" if dark else "growlanzo-full-inverse.png")
    h = w * (113 / 480)
    c.drawImage(str(p), x, y, width=w, height=h, mask="auto")
    return h


def image_cover(c, path, x, y, w, h, r=12, focus=(0.5, 0.5), border=None, bw=1):
    im = Image.open(path).convert("RGB")
    iw, ih = im.size
    target = w / h
    src = iw / ih
    if src > target:
        nw = int(ih * target)
        left = int((iw - nw) * focus[0])
        im = im.crop((left, 0, left + nw, ih))
    else:
        nh = int(iw / target)
        top = int((ih - nh) * focus[1])
        im = im.crop((0, top, iw, top + nh))
    im = im.resize((int(w * 2), int(h * 2)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=93)
    buf.seek(0)
    c.saveState()
    p = c.beginPath()
    p.roundRect(x, y, w, h, r)
    c.clipPath(p, stroke=0, fill=0)
    c.drawImage(ImageReader(buf), x, y, width=w, height=h, mask=None)
    c.restoreState()
    if border is not None:
        round_rect(c, x, y, w, h, r, fill=None, stroke=border, sw=bw)


def image_plain(c, path, x, y, w, h, r=10, border=LINE, shadow_on=True):
    if shadow_on:
        shadow(c, x, y, w, h, r, dy=-3, alpha=0.09)
    c.saveState()
    p = c.beginPath()
    p.roundRect(x, y, w, h, r)
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(WHITE)
    c.rect(x, y, w, h, fill=1, stroke=0)
    im = Image.open(path).convert("RGB")
    iw, ih = im.size
    target = w / h
    src = iw / ih
    if src > target:
        nw = int(ih * target)
        left = (iw - nw) // 2
        im = im.crop((left, 0, left + nw, ih))
    else:
        nh = int(iw / target)
        top = (ih - nh) // 2
        im = im.crop((0, top, iw, top + nh))
    im = im.resize((int(w * 2), int(h * 2)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=94)
    buf.seek(0)
    c.drawImage(ImageReader(buf), x, y, width=w, height=h, mask=None)
    c.restoreState()
    if border is not None:
        round_rect(c, x, y, w, h, r, fill=None, stroke=border, sw=1)


def bg_light(c):
    c.setFillColor(CREAM)
    c.rect(0, 0, W, H, fill=1, stroke=0)


def bg_dark(c, cover=False):
    c.setFillColor(INK)
    c.rect(0, 0, W, H, fill=1, stroke=0)
    # soft green glows
    for cx, cy, r, a in [(930, 520, 280, 0.16), (860, 20, 220, 0.08), (20, 10, 200, 0.06)]:
        c.saveState()
        c.setFillColor(GREEN_BRIGHT)
        c.setFillAlpha(a)
        c.circle(cx, cy, r, fill=1, stroke=0)
        c.restoreState()
    # subtle grid
    c.saveState()
    c.setStrokeColor(WHITE)
    c.setStrokeAlpha(0.035)
    c.setLineWidth(0.5)
    if cover:
        for gx in range(0, W, 40):
            c.line(gx, 0, gx, H)
        for gy in range(0, H, 40):
            c.line(0, gy, W, gy)
    c.restoreState()


def footer(c, n, dark=False, label="Growlanzo · Pre-Seed 2026"):
    color = WHITE if dark else SOFT
    line = LINE_DARK if dark else LINE
    c.saveState()
    c.setStrokeColor(line)
    c.setLineWidth(0.6)
    c.line(48, 34, 912, 34)
    c.restoreState()
    txt(c, 48, 20, label.upper(), "Jakarta-Semi", 7.3, color, alpha=0.72 if dark else 0.95)
    txt(c, 912, 20, f"{n:02d} / {TOTAL:02d}", "Jakarta-Semi", 7.3, color, "right", alpha=0.72 if dark else 0.95)


def header(c, n, eyebrow, title, subtitle=None, title_size=28):
    bg_light(c)
    logo(c, dark=False, x=48, y=505, h=21)
    txt(c, 912, 512, "PRE-SEED 2026", "Jakarta-Bold", 7.4, MUTED, "right")
    txt(c, 48, 478, eyebrow.upper(), "Jakarta-Bold", 8.0, GREEN)
    sz = fit_txt(c, 48, 447, title, "Jakarta-XB", title_size, 21.5, 864, INK)
    if subtitle:
        txt(c, 48, 426, subtitle, "Jakarta", 10.8, SOFT)
    footer(c, n)
    return 447


def corner_tag(c, x, y, label, color=GREEN, bg=MINT):
    tw = pdfmetrics.stringWidth(label.upper(), "Jakarta-Bold", 7.2) + 18
    round_rect(c, x, y, tw, 19, 9.5, fill=bg)
    txt(c, x + 9, y + 6, label.upper(), "Jakarta-Bold", 7.2, color)


# ---------- slides ----------
def slide_cover(c, n):
    bg_dark(c, cover=True)

    # decorative rings + accent bars
    c.saveState()
    c.setStrokeColor(LIME)
    c.setStrokeAlpha(0.18)
    c.setLineWidth(1)
    c.circle(820, 280, 250, fill=0, stroke=1)
    c.circle(820, 280, 318, fill=0, stroke=1)
    c.restoreState()
    c.saveState()
    c.setFillColor(LIME)
    c.rect(0, 0, 7, 540, fill=1, stroke=0)
    c.restoreState()

    logo(c, dark=True, x=52, y=472, h=34)

    pill(c, 52, 424, 250, 25, "PRE-SEED FUNDING PROPOSAL  ·  2026", fill=LIME, color=INK, size=8.2)

    txt(c, 52, 352, "The AI-first", "Jakarta-XB", 47, WHITE)
    txt(c, 52, 300, "freelance marketplace", "Jakarta-XB", 47, WHITE)
    txt(c, 52, 248, "built for India.", "Jakarta-XB", 47, LIME)

    para(c, 54, 220, 560,
         "Find the right talent. Protect every payment. Get work done in one place. "
         "Growlanzo earns one flat 5% only when the freelancer gets paid.",
         size=12.2, leading=18.5, color=HexColor("#D7E2DB"))

    pill(c, 54, 136, 132, 22, "COMPANY INCORPORATED", fill=HexColor("#1A3326"), color=LIME, size=7.2, stroke=LINE_DARK)
    pill(c, 194, 136, 168, 22, "WEBSITE LIVE · LAUNCH-READY", fill=HexColor("#1A3326"), color=LIME, size=7.2, stroke=LINE_DARK)
    pill(c, 370, 136, 150, 22, "AI MATCHING · TEAM PROJECTS", fill=HexColor("#1A3326"), color=LIME, size=7.2, stroke=LINE_DARK)

    # bottom proof points
    stats = [("₹0", "client platform fee"), ("5%", "flat, only on payout"), ("100%", "merit-based ranking")]
    x = 54
    for i, (v, l) in enumerate(stats):
        txt(c, x, 104, v, "Jakarta-XB", 21, WHITE)
        txt(c, x, 86, l, "Jakarta-Med", 8.2, HexColor("#A9BAB0"))
        x += 175
        if i < 2:
            c.saveState()
            c.setStrokeColor(WHITE)
            c.setStrokeAlpha(0.16)
            c.line(x - 24, 82, x - 24, 112)
            c.restoreState()

    # founder portrait card
    cx, cy, cw, ch = 678, 86, 232, 364
    round_rect(c, cx - 8, cy - 10, cw + 8, ch + 8, 24, fill=None, stroke=LIME, sw=1, alpha=0.28)
    round_rect(c, cx, cy, cw, ch, 22, fill=CARD_DARK, stroke=LINE_DARK, sw=1)
    image_cover(c, ASSETS / "founder.jpg", cx + 10, cy + 62, cw - 20, ch - 72, r=14, focus=(0.5, 0.25))
    txt(c, cx + 16, cy + 40, "MOHAMMAD MIRAN KHAN", "Jakarta-Bold", 10.6, WHITE)
    txt(c, cx + 16, cy + 23, "Founder & CEO, Growlanzo", "Jakarta-Med", 8.7, LIME)
    # small icon badge on the photo
    c.saveState()
    c.setFillColor(LIME)
    c.circle(cx + cw - 30, cy + 72, 13, fill=1, stroke=0)
    txt(c, cx + cw - 30, cy + 67.5, "G", "Jakarta-XB", 13, INK, "center")
    c.restoreState()

    footer(c, n, dark=True, label="Confidential · Growlanzo · www.growlanzo.com")


def slide_founder(c, n):
    header(c, n, "Founder & Company Overview", "A founder-led mission to make independent work fair.")

    # photo card
    px, py, pw, ph = 48, 82, 262, 334
    shadow(c, px, py, pw, ph, 20, dy=-4, alpha=0.10)
    round_rect(c, px, py, pw, ph, 20, fill=CARD_DARK)
    image_cover(c, ASSETS / "founder.jpg", px, py + 44, pw, ph - 44, r=18, focus=(0.5, 0.18))
    # cover the rounded bottom of the photo with a dark name bar
    c.saveState()
    p = c.beginPath()
    p.roundRect(px, py, pw, 46, 18)
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(CARD_DARK)
    c.rect(px, py, pw, 46, fill=1, stroke=0)
    c.restoreState()
    txt(c, px + 18, py + 26, "MOHAMMAD MIRAN KHAN", "Jakarta-Bold", 11.2, WHITE)
    txt(c, px + 18, py + 11, "Founder & Chief Executive Officer", "Jakarta-Med", 8.2, LIME)
    # lime corner accent
    c.saveState()
    c.setStrokeColor(LIME)
    c.setLineWidth(2.2)
    c.setLineCap(1)
    c.line(px - 6, py + ph - 46, px - 6, py + ph - 8)
    c.line(px - 6, py + ph - 8, px + 32, py + ph - 8)
    c.restoreState()

    x, w = 342, 570
    txt(c, x, 386, "COMPANY OVERVIEW", "Jakarta-Bold", 8.0, GREEN)
    h = para(c, x, 380, w,
             "Growlanzo is an India-first, AI-assisted freelancing marketplace, incorporated in India as "
             "Growlanzo Private Limited. It joins <b>talent discovery, contracts, collaboration, escrow "
             "payments and reputation</b> into one workflow — so clients hire on fit and freelancers get paid on proof.",
             size=11.2, leading=16.6, color=INK)
    y = 380 - h - 12

    c.saveState()
    c.setStrokeColor(LINE)
    c.line(x, y, 912, y)
    c.restoreState()
    y -= 20

    txt(c, x, y, "Mohammad Miran Khan", "Jakarta-XB", 14.3, INK)
    txt(c, x + 180, y, "Founder & CEO", "Jakarta-Bold", 8.6, GREEN)
    y -= 17
    h = para(c, x, y, w,
             "He started Growlanzo after seeing the same gap in freelance work: good people lose jobs "
             "to the loudest proposal, and good work waits too long to get paid. His answer is a platform "
             "where AI finds the right fit, escrow protects the money, and every contract has a workspace built in.",
             size=10.2, leading=15.4, color=SOFT)
    y -= h + 14

    # quote
    quote_top = y + 2
    q_text = "“We are not building another job board. We are building the trust layer for independent work.”"
    q_style = ParagraphStyle("q", fontName="Jakarta-Semi", fontSize=10.5, leading=15.2, textColor=INK)
    qp = Paragraph(q_text, q_style)
    _, qh = qp.wrapOn(c, w - 20, 100)
    round_rect(c, x, quote_top - qh - 14, w, qh + 18, 10, fill=MINT)
    c.saveState()
    c.setFillColor(GREEN_BRIGHT)
    c.roundRect(x, quote_top - qh - 14, 4, qh + 18, 2, fill=1, stroke=0)
    c.restoreState()
    qp.drawOn(c, x + 16, quote_top - qh - 5)

    # company snapshot tiles
    ty = 82
    tiles = [
        ("INC", "Incorporated in India"),
        ("LIVE", "Online at growlanzo.com"),
        ("READY", "Built and launch-ready"),
        ("1,000+", "Automated tests passing"),
    ]
    tw = 132
    gap = 14
    for i, (val, label) in enumerate(tiles):
        tx = x + i * (tw + gap)
        round_rect(c, tx, ty, tw, 76, 11, fill=WHITE, stroke=LINE, sw=1)
        txt(c, tx + 12, ty + 45, val, "Jakarta-XB", 19 if len(val) < 4 else 17, GREEN if i == 0 else INK)
        para(c, tx + 12, ty + 35, tw - 20, label, size=7.7, leading=10.2, color=SOFT)


def slide_problem(c, n):
    header(c, n, "The Problem", "Freelance work still runs on hope, not proof.")

    # left fee comparison panel
    x, y, w, h = 48, 150, 280, 224
    round_rect(c, x, y, w, h, 18, fill=CARD_DARK)
    txt(c, x + 20, y + h - 26, "THE FEE GAP ON A ₹50,000 PROJECT", "Jakarta-Bold", 7.6, LIME)
    txt(c, x + 20, y + h - 76, "20%", "Jakarta-XB", 43, WHITE)
    txt(c, x + 20, y + h - 94, "Fiverr seller fee", "Jakarta-Med", 9.2, HexColor("#B6C6BC"))
    # bars
    by1 = y + 62
    round_rect(c, x + 20, by1, 238, 16, 8, fill=HexColor("#263B30"))
    round_rect(c, x + 20, by1, 238, 16, 8, fill=RED)
    txt(c, x + 20, by1 - 15, "Up to ₹10,000 lost", "Jakarta-Bold", 9.2, WHITE)
    by2 = y + 22
    round_rect(c, x + 20, by2, 238, 12, 6, fill=HexColor("#263B30"))
    round_rect(c, x + 20, by2, 60, 12, 6, fill=LIME)
    txt(c, x + 88, by2 + 1.5, "₹2,500 on Growlanzo (5%)", "Jakarta-Bold", 8.3, LIME)

    # problem cards
    px, pw = 350, 562
    items = [
        ("01", "Trust starts too late", "Work begins before money is locked. Late payment and scope fights kill good deals."),
        ("02", "Proposals are noise", "Clients get dozens of bids sorted by arrival, not fit. The best person is often buried."),
        ("03", "Tools live in five places", "Chat, files, tasks, invoices and payments sit in separate apps. Work slows down."),
        ("04", "Global platforms are not built for India", "USD pricing, foreign payouts and no GST-ready INR workflow create friction and loss."),
    ]
    top = 382
    row_h = 66
    for i, (num, title, desc) in enumerate(items):
        yy = top - i * (row_h + 8) - row_h
        round_rect(c, px, yy, pw, row_h, 12, fill=WHITE, stroke=LINE, sw=1)
        round_rect(c, px + 14, yy + 17, 32, 32, 10, fill=MINT)
        txt(c, px + 30, yy + 28, num, "Jakarta-XB", 10.2, GREEN, "center")
        txt(c, px + 58, yy + 39, title, "Jakarta-Bold", 11.5, INK)
        para(c, px + 58, yy + 27, pw - 74, desc, size=9.2, leading=13.2, color=SOFT)

    txt(c, 48, 71, "Global platforms take more, and still leave trust, fit and collaboration to chance.", "Jakarta-Semi", 9.7, INK)
    txt(c, 48, 49, "Sources: Fiverr Help Center (seller fee 20%); Upwork Help Center (freelancer service fee 0–15%), checked Dec 2026. Growlanzo: flat 5% of released payout.",
        "Jakarta", 7.0, MUTED)


def slide_market(c, n):
    header(c, n, "Market Opportunity", "India is the talent engine. The market is moving online.")

    # left market size card
    x, y, w, h = 48, 108, 286, 288
    round_rect(c, x, y, w, h, 18, fill=CARD_DARK)
    txt(c, x + 22, y + h - 27, "INDIA FREELANCE PLATFORMS MARKET", "Jakarta-Bold", 7.6, LIME)
    txt(c, x + 22, y + h - 85, "$1.54B", "Jakarta-XB", 42, WHITE)
    txt(c, x + 22, y + h - 104, "by 2033, from $265.1M in 2025", "Jakarta-Med", 9.6, HexColor("#C7D5CC"))
    txt(c, x + 22, y + h - 134, "5.8×", "Jakarta-XB", 25, LIME)
    txt(c, x + 84, y + h - 130, "growth in eight years", "Jakarta-Med", 9.2, HexColor("#C7D5CC"))
    # cagr chip
    round_rect(c, x + 22, y + 26, 242, 52, 12, fill=HexColor("#1A3326"), stroke=LINE_DARK, sw=1)
    txt(c, x + 36, y + 55, "25.1%", "Jakarta-XB", 20, LIME)
    txt(c, x + 110, y + 57, "CAGR", "Jakarta-Bold", 9.5, WHITE)
    txt(c, x + 110, y + 43, "2026 – 2033", "Jakarta-Med", 8.2, HexColor("#AFC2B6"))
    txt(c, x + 36, y + 36, "One of India's fastest-growing platform markets.", "Jakarta-Med", 7.9, HexColor("#AFC2B6"))

    # right chart card
    cx, cy, cw, ch = 354, 108, 558, 288
    round_rect(c, cx, cy, cw, ch, 18, fill=WHITE, stroke=LINE, sw=1)
    txt(c, cx + 24, cy + ch - 28, "MARKET REVENUE, USD MILLION", "Jakarta-Bold", 7.6, MUTED)
    pill(c, cx + cw - 130, cy + ch - 37, 106, 23, "25.1% CAGR", fill=MINT, color=GREEN, size=7.8)

    base_y = cy + 48
    max_h = 146
    bars = [("2025", 265.1, 25, GREEN, "$265.1M"), ("2033", 1536.2, 146, LIME, "$1,536.2M")]
    # grid lines
    for i, gy in enumerate([base_y + max_h, base_y + max_h * 0.66, base_y + max_h * 0.33, base_y]):
        c.saveState()
        c.setStrokeColor(LINE)
        c.setLineWidth(0.6)
        c.setDash(3, 4) if i else None
        c.line(cx + 66, gy, cx + cw - 34, gy)
        c.restoreState()
    bx_positions = [cx + 148, cx + 348]
    for (label, val, bh, color, ltxt), bx in zip(bars, bx_positions):
        round_rect(c, bx, base_y, 96, bh, 10, fill=color)
        txt(c, bx + 48, base_y + bh + 12, ltxt, "Jakarta-XB", 18 if val > 300 else 15, INK, "center")
        txt(c, bx + 48, base_y - 21, label, "Jakarta-Bold", 10, SOFT, "center")
    # growth arrow
    arrow(c, cx + 274, base_y + 42, cx + 334, base_y + 116, GREEN, 1.6, 6)
    txt(c, cx + 306, base_y + 92, "5.8×", "Jakarta-XB", 12, GREEN, "center")

    # bottom three facts
    facts = [
        ("1.2 Cr", "gig & platform workers in India, FY25"),
        ("+55%", "gig workforce growth, FY21 to FY25"),
        ("23.5 Mn", "projected gig workers by 2029–30"),
    ]
    fw = (864 - 2 * 14) / 3
    for i, (val, label) in enumerate(facts):
        fx = 48 + i * (fw + 14)
        round_rect(c, fx, 86, fw, 2, 0, fill=LINE)
        txt(c, fx, 65, val, "Jakarta-XB", 22, GREEN)
        txt(c, fx, 51, label, "Jakarta-Med", 8.3, SOFT)

    txt(c, 48, 39, "Sources: Grand View Research, India Freelance Platforms Market Outlook (Feb 2026); PIB / Economic Survey 2025-26 (Jan 2026); NITI Aayog (2022).",
        "Jakarta", 6.6, MUTED)


def slide_solution(c, n):
    header(c, n, "The Solution", "From brief to payout, one platform does it all.")

    steps = [
        ("01", "Post a brief", "Set scope and a fixed budget in ₹."),
        ("02", "AI shortlist", "Ranked on fit, with a reason on every match."),
        ("03", "Fund escrow", "Money is locked before work begins."),
        ("04", "Work together", "Solo or team project: chat, files, tasks and milestones."),
        ("05", "Approve & pay", "5% is withheld at release. The rest goes to the wallet."),
    ]
    sw = (864 - 4 * 12) / 5
    sy, sh = 300, 94
    for i, (num, title, desc) in enumerate(steps):
        sx = 48 + i * (sw + 12)
        fill = CARD_DARK if i == 4 else WHITE
        stroke = CARD_DARK if i == 4 else LINE
        round_rect(c, sx, sy, sw, sh, 13, fill=fill, stroke=stroke, sw=1)
        txt(c, sx + 13, sy + sh - 24, num, "Jakarta-XB", 17, LIME if i == 4 else GREEN)
        txt(c, sx + 43, sy + sh - 24, title, "Jakarta-Bold", 10.6, WHITE if i == 4 else INK)
        para(c, sx + 13, sy + sh - 34, sw - 24, desc, size=8.3, leading=11.6, color=HexColor("#C2D1C7") if i == 4 else SOFT)
        if i < 4:
            arrow(c, sx + sw + 1.5, sy + sh / 2, sx + sw + 10.5, sy + sh / 2, GREEN, 1.1, 3.5)

    # product preview
    image_plain(c, PRODUCT / "client-overview.png", 48, 82, 520, 196, r=12, border=LINE)
    round_rect(c, 58, 90, 136, 22, 11, fill=INK, stroke=None)
    txt(c, 126, 96.5, "LIVE CLIENT DASHBOARD", "Jakarta-Bold", 7.0, WHITE, "center")

    # right feature list
    fx, fw = 592, 320
    txt(c, fx, 270, "WHAT EVERY MEMBER GETS", "Jakarta-Bold", 8.0, GREEN)
    feats = [
        ("AI matching + AI assistant", "Ranked shortlist with reasons. Design goal: up to 10× faster hiring."),
        ("Escrow on every contract", "Released on approval or after the 24-hour review window."),
        ("Workspace + team projects", "Chat, asset locker, Kanban tasks and milestones — one contract per role."),
        ("Wallet + GST-ready invoices", "INR-native payouts and a clean record for every project."),
        ("Free growth tools", "3-tier packages, 6 skill tracks, contests and referrals."),
    ]
    fy = 252
    for title, desc in feats:
        check(c, fx + 8, fy - 4, 7.5, GREEN, WHITE)
        txt(c, fx + 24, fy - 8, title, "Jakarta-Bold", 9.8, INK)
        para(c, fx + 24, fy - 14, fw - 24, desc, size=8.4, leading=11.4, color=SOFT)
        fy -= 34.5
    footer(c, n)


def slide_client(c, n):
    header(c, n, "Product · For Clients", "The right freelancer, not the loudest proposal.")

    # screenshot
    image_plain(c, PRODUCT / "ai-matching.png", 48, 86, 552, 310.5, r=13, border=LINE)
    pill(c, 60, 94, 172, 23, "AI MATCHES · CLIENT VIEW", fill=INK, color=WHITE, size=7.0)

    # right copy
    x, w = 628, 284
    txt(c, x, 382, "HIRE ON FIT", "Jakarta-Bold", 8.0, GREEN)
    blocks = [
        ("Merit is the only ranking", "Skills, category, budget, experience and availability decide the order. No paid placement. Ever."),
        ("A reason on every match", "Clients see why each freelancer fits before they invite — not just a list of names."),
        ("Up to 10× faster hiring", "Design goal: a ranked shortlist replaces manual screening of dozens of proposals. Measured times will be published after paid launch."),
    ]
    y = 366
    for i, (title, desc) in enumerate(blocks):
        round_rect(c, x, y - 68, w, 64, 11, fill=WHITE, stroke=LINE, sw=1)
        txt(c, x + 14, y - 23, title, "Jakarta-Bold", 10.2, INK)
        para(c, x + 14, y - 30, w - 28, desc, size=8.6, leading=12.0, color=SOFT)
        y -= 74

    # bottom stat strip
    vals = [("₹0", "client platform fee"), ("Fixed ₹", "budget, no surprise add-ons"), ("24h", "review window, then auto-release")]
    bw = 176
    for i, (v, l) in enumerate(vals):
        bx = 48 + i * (bw + 12)
        round_rect(c, bx, 56, bw, 0.7, 0, fill=LINE)
    # stats along the bottom right? Put a mini strip under screenshot
    c.saveState()
    c.setFillColor(MINT)
    c.roundRect(48, 48, 552, 28, 9, fill=1, stroke=0)
    c.restoreState()
    txt(c, 62, 57.5, "Client pays the agreed budget. Growlanzo adds nothing at checkout.", "Jakarta-Semi", 8.5, GREEN)
    txt(c, 912, 59, "No bidding fees  ·  No buyer premium  ·  No paid ranking", "Jakarta-Med", 7.6, MUTED, "right")


def slide_freelancer(c, n):
    header(c, n, "Product · For Freelancers", "Do the work, see the money, keep 95%.")

    # left cards
    x, w = 48, 284
    cards = [
        ("Keep 95% of every payout", "A flat 5% is withheld only when money is released. No upfront fee, no monthly fee to work."),
        ("Paid on proof, not promises", "Escrow is funded before work starts and auto-releases after the 24-hour review window."),
        ("Grow on reputation", "Reviews, 3-tier packages, free skill courses and certificates turn good work into the next job."),
    ]
    y = 382
    for title, desc in cards:
        round_rect(c, x, y - 70, w, 70, 12, fill=WHITE, stroke=LINE, sw=1)
        c.saveState()
        c.setFillColor(GREEN_BRIGHT)
        c.roundRect(x, y - 70, 4, 70, 2, fill=1, stroke=0)
        c.restoreState()
        txt(c, x + 18, y - 23, title, "Jakarta-Bold", 10.4, INK)
        para(c, x + 18, y - 31, w - 34, desc, size=8.7, leading=12.2, color=SOFT)
        y -= 78

    # payout example dark mini card
    ey = 92
    round_rect(c, x, ey, w, 48, 11, fill=CARD_DARK)
    txt(c, x + 14, ey + 27, "₹10,000 contract", "Jakarta-Bold", 9.0, WHITE)
    arrow(c, x + 116, ey + 31, x + 138, ey + 31, LIME, 1.2, 4)
    txt(c, x + 148, ey + 26, "₹9,500", "Jakarta-XB", 16, LIME)
    txt(c, x + 210, ey + 27, "to you", "Jakarta-Med", 8.2, HexColor("#B8C9BE"))
    txt(c, x + 14, ey + 11, "Platform fee: ₹500 (5%)  ·  Client pays ₹10,000", "Jakarta-Med", 7.2, HexColor("#A9BBB0"))

    # screenshot
    image_plain(c, PRODUCT / "workspace.png", 360, 86, 552, 310.5, r=13, border=LINE)
    pill(c, 372, 94, 194, 23, "CO-WORKING WORKSPACE · LIVE", fill=INK, color=WHITE, size=7.0)

    c.saveState()
    c.setFillColor(MINT)
    c.roundRect(360, 48, 552, 28, 9, fill=1, stroke=0)
    c.restoreState()
    txt(c, 374, 57.5, "One contract page: chat, files, tasks, milestones and escrow state.", "Jakarta-Semi", 8.5, GREEN)
    txt(c, 912, 59, "No handoffs. No missed messages.", "Jakarta-Med", 7.6, MUTED, "right")


def slide_comparison(c, n):
    header(c, n, "The Difference", "Why members choose Growlanzo.")

    col_x = [48, 236, 548]
    col_w = [188, 312, 364]
    top = 388
    header_h = 38
    row_h = 33.5
    rows = [
        ("Freelancer fee", "Fiverr 20%; Upwork 0–15%", "Flat 5%, only when paid"),
        ("Client platform fee", "Fiverr ~5.5%+; Upwork 5% (Basic)", "₹0 — pay the agreed budget"),
        ("Payment safety", "Varies by platform and contract", "Escrow before work; 24h review"),
        ("Ranking", "Paid boosts can affect visibility", "100% merit-based. Never bought."),
        ("Workspace", "Chat plus separate third-party tools", "Chat, files, tasks, milestones in one"),
        ("Team projects", "Usually one freelancer per contract", "Many roles, one contract and escrow each"),
        ("Money flow", "USD-first; FX and payout loss", "INR-native; GST-ready invoices"),
        ("Support", "Tickets and email queues", "In-app AI support that reads your account"),
    ]
    total_h = header_h + row_h * len(rows)
    shadow(c, 48, top - total_h, 864, total_h, 14, dy=-3, alpha=0.07)
    # header
    c.saveState()
    p = c.beginPath()
    p.roundRect(48, top - header_h, 864, header_h, 14)
    c.clipPath(p, stroke=0, fill=0)
    c.setFillColor(CARD_DARK)
    c.rect(48, top - header_h, 864, header_h + 2, fill=1, stroke=0)
    c.restoreState()
    txt(c, col_x[0] + 14, top - 24, "WHAT MATTERS", "Jakarta-Bold", 7.8, HexColor("#A9BBB0"))
    txt(c, col_x[1] + 14, top - 24, "TYPICAL GLOBAL MARKETPLACE", "Jakarta-Bold", 7.8, HexColor("#A9BBB0"))
    txt(c, col_x[2] + 14, top - 24, "GROWLANZO", "Jakarta-Bold", 8.2, LIME)

    for i, (label, global_txt, ours) in enumerate(rows):
        ry = top - header_h - (i + 1) * row_h
        c.saveState()
        c.setFillColor(WHITE if i % 2 == 0 else HexColor("#F3F7F1"))
        c.rect(48, ry, 864, row_h, fill=1, stroke=0)
        c.restoreState()
        # highlight Growlanzo column
        c.saveState()
        c.setFillColor(MINT if i % 2 == 0 else HexColor("#E1F0DF"))
        c.rect(col_x[2], ry, col_w[2], row_h, fill=1, stroke=0)
        c.restoreState()
        txt(c, col_x[0] + 14, ry + 13, label, "Jakarta-Bold", 9.0, INK)
        txt(c, col_x[1] + 14, ry + 13, global_txt, "Jakarta", 8.8, SOFT)
        check(c, col_x[2] + 20, ry + 17.2, 6.6, GREEN, WHITE)
        txt(c, col_x[2] + 34, ry + 13, ours, "Jakarta-Bold", 9.0, FOREST)
        c.saveState()
        c.setStrokeColor(LINE)
        c.setLineWidth(0.55)
        c.line(48, ry, 912, ry)
        c.restoreState()

    # outline
    round_rect(c, 48, top - total_h, 864, total_h, 14, fill=None, stroke=LINE, sw=1)
    # summary strip
    round_rect(c, 48, 54, 864, 26, 8, fill=INK)
    txt(c, 62, 62.5, "One fee. One ledger. One workspace. Built for India.", "Jakarta-Semi", 8.6, WHITE)
    txt(c, 898, 62.5, "Lower cost + higher trust = a better marketplace", "Jakarta-Med", 8.0, LIME, "right")
    txt(c, 48, 38, "Global fee references: Fiverr Help Center and Upwork Help Center, checked Dec 2026. “Typical” describes common marketplace models, not every platform.", "Jakarta", 6.8, MUTED)


def slide_uniqueness(c, n):
    bg_dark(c)
    logo(c, dark=True, x=48, y=505, h=21)
    txt(c, 912, 512, "PRE-SEED 2026", "Jakarta-Bold", 7.4, HexColor("#8FA598"), "right")
    txt(c, 48, 478, "OUR UNIQUENESS", "Jakarta-Bold", 8.0, LIME)
    fit_txt(c, 48, 447, "Four advantages that are hard to copy.", "Jakarta-XB", 28, 21.5, 864, WHITE)

    cards = [
        ("01", "Trust is coded into the ledger",
         "Escrow, server-side money rules and a flat 5% withheld only at release. The client pays the agreed amount. Always.",
         "₹0 client fee · 5% on payout"),
        ("02", "AI works inside the workflow",
         "Matching, writing and support read the member's live account state. Design goal: up to 10× faster hiring than manual screening.",
         "AI matching + AI support in-app"),
        ("03", "One place to hire, work and get paid",
         "The contract page is the workspace: chat, asset locker, Kanban tasks, milestones, escrow and invoice. Team projects give each role its own contract and escrow.",
         "0 handoffs · team projects"),
        ("04", "Built for India's next digital workforce",
         "INR-native payments, GST-ready invoices, 145 live categories, team projects and free skill courses to close the skill gap.",
         "INR-first · 6 skill tracks"),
    ]
    cw, ch = 422, 128
    positions = [(48, 278), (490, 278), (48, 138), (490, 138)]
    for (num, title, desc, tag), (x, y) in zip(cards, positions):
        round_rect(c, x, y, cw, ch, 15, fill=CARD_DARK, stroke=LINE_DARK, sw=1)
        round_rect(c, x + 16, y + ch - 36, 30, 24, 8, fill=HexColor("#1D3B2B"))
        txt(c, x + 31, y + ch - 28, num, "Jakarta-XB", 9.2, LIME, "center")
        txt(c, x + 56, y + ch - 29, title, "Jakarta-Bold", 11.4, WHITE)
        para(c, x + 16, y + ch - 44, cw - 32, desc, size=8.8, leading=12.4, color=HexColor("#C3D2C8"))
        txt(c, x + 16, y + 14, tag.upper(), "Jakarta-Bold", 7.4, LIME)

    # flywheel strip
    round_rect(c, 48, 58, 864, 56, 13, fill=HexColor("#10271B"), stroke=LINE_DARK, sw=1)
    txt(c, 64, 91, "THE FLYWHEEL", "Jakarta-Bold", 7.5, LIME)
    flow = ["More clients", "More paid work", "More freelancers", "Richer proof", "Better AI matching", "Faster hiring"]
    fx = 64
    fw = [92, 104, 108, 88, 126, 100]
    for i, (step, sw_) in enumerate(zip(flow, fw)):
        txt(c, fx, 70, step, "Jakarta-Semi", 8.1, WHITE)
        fx += sw_
        if i < len(flow) - 1:
            arrow(c, fx - 10, 73, fx - 1, 73, LIME, 1.0, 3.2)
            fx += 7

    footer(c, n, dark=True)


def slide_business(c, n):
    header(c, n, "Business Model", "Revenue only when work gets paid.")

    # left revenue lines
    x, w = 48, 344
    round_rect(c, x, 286, w, 102, 16, fill=CARD_DARK)
    txt(c, x + 20, 349, "5%", "Jakarta-XB", 34, LIME)
    txt(c, x + 90, 351, "flat commission", "Jakarta-Bold", 12.0, WHITE)
    para(c, x + 90, 341, w - 108, "On GMV, withheld from the freelancer payout at release. Clients pay ₹0. Team projects: 5% per role.",
         size=8.4, leading=11.7, color=HexColor("#C1D0C7"))
    txt(c, x + 20, 302, "OUR CORE REVENUE LINE", "Jakarta-Bold", 7.2, HexColor("#8FA598"))

    lines = [
        ("₹199", "/ month", "Premium (optional)", "1,000 AI messages, 1,000 AI writings, advanced analytics and priority support. 14-day trial, no card. Never affects ranking."),
        ("~2%", "at cost", "Withdrawal fee", "Passed through at the real payment-gateway transfer cost. Shown separately from commission."),
    ]
    ly = 196
    for big, small, title, desc in lines:
        round_rect(c, x, ly, w, 80, 13, fill=WHITE, stroke=LINE, sw=1)
        txt(c, x + 16, ly + 53, big, "Jakarta-XB", 19, GREEN)
        txt(c, x + 64, ly + 54, small, "Jakarta-Med", 7.8, MUTED)
        txt(c, x + 122, ly + 55, title, "Jakarta-Bold", 10.0, INK)
        para(c, x + 16, ly + 41, w - 32, desc, size=8.1, leading=11.3, color=SOFT)
        ly -= 90

    # right unit economics
    rx, ry, rw, rh = 412, 128, 500, 260
    round_rect(c, rx, ry, rw, rh, 16, fill=WHITE, stroke=LINE, sw=1)
    txt(c, rx + 20, ry + rh - 28, "UNIT ECONOMICS · A ₹1,00,000 PROJECT", "Jakarta-Bold", 7.8, MUTED)
    # flow boxes
    bx = rx + 20
    by = ry + 140
    boxes = [
        ("Client pays", "₹1,00,000", MINT, GREEN, INK),
        ("Held in escrow", "₹1,00,000", INK_2, WHITE, WHITE),
        ("Freelancer gets", "₹95,000", MINT, GREEN, INK),
    ]
    bw_, bh_ = 132, 58
    for i, (label, value, bg, label_col, val_col) in enumerate(boxes):
        round_rect(c, bx, by, bw_, bh_, 11, fill=bg)
        txt(c, bx + 12, by + 39, label, "Jakarta-Med", 7.8, label_col)
        txt(c, bx + 12, by + 16, value, "Jakarta-XB", 15.0, val_col)
        if i < 2:
            arrow(c, bx + bw_ + 4, by + bh_ / 2, bx + bw_ + 26, by + bh_ / 2, GREEN, 1.3, 4.5)
        bx += bw_ + 32
    # commission callout
    round_rect(c, rx + 20, ry + 44, 210, 72, 11, fill=LIME_2, stroke=HexColor("#CDE9B8"), sw=1)
    txt(c, rx + 34, ry + 90, "₹5,000", "Jakarta-XB", 23, GREEN)
    txt(c, rx + 34, ry + 72, "Growlanzo commission (5%)", "Jakarta-Bold", 8.4, INK)
    txt(c, rx + 34, ry + 57, "Collected once, at release.", "Jakarta-Med", 7.6, SOFT)
    txt(c, rx + 248, ry + 88, "Why it scales", "Jakarta-Bold", 9.4, INK)
    para(c, rx + 248, ry + 77, 232,
         "Revenue grows with GMV, not headcount. Every new contract adds 5% of its value as revenue.",
         size=8.4, leading=11.8, color=SOFT)

    # scenario row
    sy = 52
    txt(c, 48, sy + 40, "COMMISSION AT SCALE", "Jakarta-Bold", 7.8, GREEN)
    txt(c, 912, sy + 40, "Every ₹1 Cr of GMV adds ₹5 L of commission.", "Jakarta-Semi", 8.2, SOFT, "right")
    scenarios = [("₹1 Cr GMV", "₹5 L"), ("₹5 Cr GMV", "₹25 L"), ("₹10 Cr GMV", "₹50 L")]
    sw_ = 276
    for i, (gmv, rev) in enumerate(scenarios):
        sx = 48 + i * (sw_ + 18)
        round_rect(c, sx, sy, sw_, 30, 9, fill=WHITE, stroke=LINE, sw=1)
        txt(c, sx + 12, sy + 11, gmv, "Jakarta-Semi", 9.2, INK)
        txt(c, sx + sw_ - 12, sy + 10, rev, "Jakarta-XB", 12.0, GREEN, "right")
    txt(c, 48, 38, "Illustrative scenarios, not forecasts. Excludes optional Premium revenue and the at-cost withdrawal fee.", "Jakarta", 6.7, MUTED)


def slide_growing(c, n):
    header(c, n, "Why Growlanzo Is Growing", "Live, tested, launch-ready — and built to grow.")

    x, w = 48, 470
    txt(c, x, 386, "WHAT IS ALREADY LIVE", "Jakarta-Bold", 8.0, GREEN)
    items = [
        "Company incorporated. Website live at <b>www.growlanzo.com</b>, launch-ready.",
        "39 server functions, <b>1,000+ automated tests</b>, 103-check security audit passed.",
        "Escrow, milestones, wallet, invoices, disputes and a full operator console.",
        "AI matching with reasons, in-app AI support, and team projects per role.",
        "Zoho Mail inboxes + Brevo email — 36/36 test emails delivered.",
        "Workspace: chat, files, Kanban tasks and milestones; 6 free skill tracks.",
    ]
    iy = 364
    for it in items:
        check(c, x + 8, iy - 4, 7.4, GREEN, WHITE)
        h = para(c, x + 24, iy + 3, w - 24, it, size=9.6, leading=13.5, color=INK)
        iy -= max(h, 13.5) + 10.5

    # honest stage box
    round_rect(c, x, 86, w, 90, 11, fill=MINT_2, stroke=HexColor("#D6E9D1"), sw=1)
    txt(c, x + 14, 156, "CURRENT STAGE · INCORPORATED & LAUNCH-READY", "Jakarta-Bold", 7.2, GREEN)
    para(c, x + 14, 146, w - 28,
         "Growlanzo Private Limited is incorporated. The website is live and the code gates are green. "
         "Before public paid launch, four owner-side items remain: live RazorpayX payout keys, one real "
         "end-to-end test payment, production KYC, and the Brevo SPF DNS record. This round funds them.",
         size=8.2, leading=11.6, color=INK)

    # right tailwinds
    rx, rw = 548, 364
    txt(c, rx, 386, "WHY THE MARKET IS PULLING", "Jakarta-Bold", 8.0, GREEN)
    tailwinds = [
        ("1.2 Cr", "gig & platform workers in India in FY25, over 2% of the workforce.", "PIB / Economic Survey 2025-26"),
        ("25.1%", "CAGR in India's freelance platforms market, 2026–2033.", "Grand View Research"),
        ("23.5 Mn", "projected gig workers by 2029–30 — up from 7.7 Mn in 2020–21.", "NITI Aayog"),
    ]
    ty = 368
    for val, desc, src in tailwinds:
        round_rect(c, rx, ty - 72, rw, 68, 12, fill=WHITE, stroke=LINE, sw=1)
        txt(c, rx + 16, ty - 40, val, "Jakarta-XB", 22, GREEN)
        para(c, rx + 108, ty - 17, rw - 124, desc, size=8.5, leading=11.5, color=INK)
        txt(c, rx + 108, ty - 58, src.upper(), "Jakarta-Bold", 6.3, MUTED)
        ty -= 80

    # bottom-right statement
    round_rect(c, rx, 58, rw, 58, 12, fill=CARD_DARK)
    txt(c, rx + 16, 91, "Product risk is behind us.", "Jakarta-Bold", 12.0, WHITE)
    txt(c, rx + 16, 73, "The next gate is a repeatable paid launch.", "Jakarta-Med", 9.0, LIME)


def slide_scaling(c, n):
    header(c, n, "Scaling & Expansion", "Scale depth first. Then density. Then reach.")

    phases = [
        ("PHASE 01", "DEPTH", "Months 0–3", "Prove the paid loop",
         ["Activate payments, payouts and invoices", "Focus on 3 core categories", "250 verified freelancers", "50 lighthouse clients"],
         "Goal: first 50 paid contracts", MINT, GREEN),
        ("PHASE 02", "DENSITY", "Months 4–9", "Make each category liquid",
         ["1,000 verified freelancers", "Expand to 10 tier-2 talent cities", "Launch team projects + referrals", "Skill courses feed certified supply"],
         "Goal: 100+ paid contracts per month", WHITE, FOREST),
        ("PHASE 03", "EXPANSION", "Months 10–24", "Add reach and high-value work",
         ["5,000+ verified freelancers", "Add AI services, video and growth", "Open USD / international clients", "Enterprise teams and agency partners"],
         "Goal: repeatable, multi-category growth", CARD_DARK, LIME),
    ]
    cw = (864 - 2 * 16) / 3
    for i, (phase, name, time, tagline, bullets, goal, bg, accent) in enumerate(phases):
        x = 48 + i * (cw + 16)
        y, h = 142, 244
        dark = bg == CARD_DARK
        round_rect(c, x, y, cw, h, 16, fill=bg, stroke=LINE if not dark else LINE_DARK, sw=1)
        txt(c, x + 20, y + h - 27, phase, "Jakarta-Bold", 7.6, accent if not dark else LIME)
        txt(c, x + cw - 20, y + h - 27, time, "Jakarta-Med", 7.6, HexColor("#9FB2A6") if dark else MUTED, "right")
        txt(c, x + 20, y + h - 60, name, "Jakarta-XB", 25, WHITE if dark else INK)
        txt(c, x + 20, y + h - 80, tagline, "Jakarta-Med", 9.2, HexColor("#C3D2C8") if dark else SOFT)
        by = y + h - 108
        for b in bullets:
            c.saveState()
            c.setFillColor(accent if not dark else LIME)
            c.circle(x + 24, by + 4, 2.2, fill=1, stroke=0)
            c.restoreState()
            para(c, x + 34, by + 10, cw - 52, b, size=8.8, leading=12.0, color=WHITE if dark else INK)
            by -= 25
        txt(c, x + 20, y + 18, goal.upper(), "Jakarta-Bold", 7.1, accent if not dark else LIME)

    # bottom flywheel strip
    round_rect(c, 48, 58, 864, 64, 13, fill=WHITE, stroke=LINE, sw=1)
    txt(c, 64, 100, "HOW EACH PHASE FEEDS THE NEXT", "Jakarta-Bold", 7.4, GREEN)
    flow = [("Clients", "post real work"), ("Freelancers", "earn and stay"), ("Outcomes", "reviews + data"), ("Matching", "gets sharper"), ("Hiring", "gets faster")]
    fx = 64
    fw = 162
    for i, (title, sub) in enumerate(flow):
        txt(c, fx, 80, title, "Jakarta-Bold", 9.6, INK)
        txt(c, fx, 66, sub, "Jakarta-Med", 7.7, SOFT)
        fx += fw
        if i < len(flow) - 1:
            arrow(c, fx - 28, 79, fx - 8, 79, GREEN, 1.1, 3.8)


def slide_roadmap(c, n):
    header(c, n, "The Bright Future", "The next 12 months: from beta to a repeatable paid marketplace.")

    # left timeline
    x, w = 48, 470
    steps = [
        ("M1–3", "Paid launch", "Payments, payouts, invoices and KYC live. 250 verified freelancers in 3 core categories."),
        ("M4–6", "Trust at scale", "Reviews, dispute SLAs, 500 verified freelancers and the first 100 paid contracts."),
        ("M7–9", "Density", "10 tier-2 cities, team projects, courses and referrals. 750 verified freelancers."),
        ("M10–12", "Repeatable growth", "1,000 verified freelancers, 300 paid contracts, ₹45L GMV and 150 Pro members."),
    ]
    top = 382
    for i, (m, title, desc) in enumerate(steps):
        yy = top - i * 72
        # dot and line
        if i < 3:
            c.saveState()
            c.setStrokeColor(LINE)
            c.setLineWidth(1.5)
            c.line(x + 16, yy - 17, x + 16, yy - 62)
            c.restoreState()
        c.saveState()
        c.setFillColor(LIME if i == 0 else MINT)
        c.circle(x + 16, yy - 10, 14, fill=1, stroke=0)
        c.setFillColor(FOREST)
        c.circle(x + 16, yy - 10, 4, fill=1, stroke=0)
        c.restoreState()
        txt(c, x + 42, yy - 8, m, "Jakarta-Bold", 8.0, GREEN)
        txt(c, x + 94, yy - 8, title, "Jakarta-Bold", 11.6, INK)
        para(c, x + 94, yy - 17, w - 100, desc, size=8.6, leading=12.0, color=SOFT)

    # targets strip
    round_rect(c, x, 58, w, 50, 11, fill=CARD_DARK)
    targets = [("1,000", "verified freelancers"), ("300", "paid contracts"), ("₹45L", "GMV"), ("₹2.25L", "commission")]
    for i, (val, lab) in enumerate(targets):
        tx = x + 16 + i * 114
        txt(c, tx, 89, val, "Jakarta-XB", 15.5, LIME)
        txt(c, tx, 73, lab, "Jakarta-Med", 7.0, HexColor("#B6C7BC"))

    # right scale chart
    rx, ry, rw, rh = 548, 100, 364, 292
    round_rect(c, rx, ry, rw, rh, 16, fill=WHITE, stroke=LINE, sw=1)
    txt(c, rx + 20, ry + rh - 27, "COMMISSION REVENUE AT SCALE", "Jakarta-Bold", 7.8, MUTED)
    txt(c, rx + 20, ry + rh - 51, "5% of GMV, once collected", "Jakarta-XB", 14.3, INK)
    bars = [("₹1 Cr", 5, 54, GREEN), ("₹5 Cr", 25, 118, FOREST), ("₹10 Cr", 50, 176, LIME)]
    base = ry + 54
    for i, (label, val, bh, color) in enumerate(bars):
        bx = rx + 36 + i * 106
        round_rect(c, bx, base, 64, bh, 8, fill=color)
        txt(c, bx + 32, base + bh + 9, f"₹{val}L", "Jakarta-XB", 13, INK, "center")
        txt(c, bx + 32, base - 17, label + " GMV", "Jakarta-Med", 8.0, SOFT, "center")
    txt(c, rx + 20, ry + 18, "Each ₹1 Cr of GMV adds ₹5 L of commission. Premium is upside.", "Jakarta-Med", 7.7, SOFT)
    txt(c, rx, 76, "Operating targets and scenarios are illustrative plans, not forecasts or guarantees.", "Jakarta", 6.7, MUTED)


def slide_ask(c, n):
    bg_dark(c)
    logo(c, dark=True, x=48, y=505, h=21)
    txt(c, 912, 512, "PRE-SEED 2026", "Jakarta-Bold", 7.4, HexColor("#8FA598"), "right")
    txt(c, 48, 478, "THE ASK", "Jakarta-Bold", 8.0, LIME)
    txt(c, 48, 438, "Raising ₹10 lakh to turn a live product", "Jakarta-XB", 25.5, WHITE)
    txt(c, 48, 408, "into a paid marketplace.", "Jakarta-XB", 25.5, LIME)

    # left amount
    x = 48
    txt(c, x, 334, "₹10,00,000", "Jakarta-XB", 55, WHITE)
    txt(c, x, 307, "Pre-seed round  ·  12–18 months runway  ·  India-first", "Jakarta-Med", 10.3, HexColor("#C7D6CC"))
    c.saveState()
    c.setStrokeColor(LINE_DARK)
    c.line(x, 288, 444, 288)
    c.restoreState()
    bullets = [
        ("Launch the paid rails", "Payments, payouts, invoices and production KYC in the first 60 days."),
        ("Build supply and demand", "1,000 verified freelancers, Zoho Mail + Brevo email, referrals and communities."),
        ("Prove repeatable demand", "300 paid contracts and ₹45L GMV in the first 12 months."),
    ]
    by = 268
    for title, desc in bullets:
        check(c, x + 8, by - 5, 7.4, LIME, INK)
        txt(c, x + 24, by - 9, title, "Jakarta-Bold", 10.4, WHITE)
        para(c, x + 24, by - 15, 380, desc, size=8.6, leading=12.0, color=HexColor("#B9CABF"))
        by -= 43

    # right donut
    cx, cy, r = 618, 232, 80
    # card behind donut
    round_rect(c, 520, 78, 392, 326, 18, fill=CARD_DARK, stroke=LINE_DARK, sw=1)
    txt(c, 540, 382, "USE OF FUNDS", "Jakarta-Bold", 7.8, LIME)
    donut = [
        ("Marketing & growth", 30, LIME, "₹3.00L"),
        ("Technology & AI", 25, GREEN_BRIGHT, "₹2.50L"),
        ("Trust & compliance", 15, SAGE, "₹1.50L"),
        ("Team & operations", 15, TEAL, "₹1.50L"),
        ("Working capital", 15, GOLD, "₹1.50L"),
    ]
    start = 90
    for label, pct, color, amt in donut:
        ext = 360 * pct / 100
        c.saveState()
        c.setFillColor(color)
        c.wedge(cx - r, cy - r, cx + r, cy + r, start, -ext, fill=1, stroke=0)
        c.restoreState()
        start -= ext
        # tiny gap lines
        ang = math.radians(start + ext)
        c.saveState()
        c.setStrokeColor(CARD_DARK)
        c.setLineWidth(3)
        c.line(cx, cy, cx + (r + 2) * math.cos(ang), cy + (r + 2) * math.sin(ang))
        c.restoreState()
    c.saveState()
    c.setFillColor(CARD_DARK)
    c.circle(cx, cy, r - 22, fill=1, stroke=0)
    c.restoreState()
    txt(c, cx, cy + 3, "₹10L", "Jakarta-XB", 22, WHITE, "center")
    txt(c, cx, cy - 13, "TOTAL", "Jakarta-Bold", 6.8, LIME, "center")

    # legend right of donut? card is 392 wide; donut center at 614? Wait cx=688 leaves 540..912 for legend? no.
    # Put donut smaller on left of card and legend on right.
    # (We already drew at 688; keep as decorative center and put legend below? Card height 326. Let's reposition: donut center should be 612.)
    # Draw legend in two columns below if donut at 688 is too right; we will adjust cx via constant below.
    # The legend coordinates:
    lx, ly = 730, 338
    for label, pct, color, amt in donut:
        c.saveState()
        c.setFillColor(color)
        c.circle(lx + 5, ly + 3, 4.2, fill=1, stroke=0)
        c.restoreState()
        txt(c, lx + 16, ly + 1, label, "Jakarta-Semi", 8.4, WHITE)
        txt(c, lx + 16, ly - 13, f"{pct}%  ·  {amt}", "Jakarta-Med", 7.6, HexColor("#AFC2B6"))
        ly -= 41

    txt(c, 48, 72, "Targets are plans, not guarantees. Allocation is the planned use of proceeds. Next slide: the full path from marketing to payout.", "Jakarta", 6.8, HexColor("#8FA598"))
    footer(c, n, dark=True)


def slide_money_map(c, n):
    header(c, n, "Marketing to Payout", "From first email to final payout: every rupee has a job.")

    # --- marketing engine ---
    txt(c, 48, 394, "THE MARKETING ENGINE  ·  ₹3,00,000  ·  30% OF ROUND", "Jakarta-Bold", 8.0, GREEN)
    txt(c, 912, 394, "How clients and freelancers find us, trust us and come back.", "Jakarta-Med", 8.4, SOFT, "right")
    mk = [
        ("₹30,000", "Email & reach tools", "Zoho Mail team inboxes + Brevo sending, campaigns and delivery tracking. Domain email setup included."),
        ("₹1,00,000", "Content & launch campaigns", "Category pages, proof stories, founder content and launch campaigns in 3 core categories."),
        ("₹1,20,000", "Campus & city communities", "Ambassador programmes in 10 tier-2 talent cities; college and freelancer meetups."),
        ("₹50,000", "Referrals & contests", "Rewards only for real users who complete a paid contract — not for empty sign-ups."),
    ]
    mw = (864 - 3 * 12) / 4
    for i, (amt, title, desc) in enumerate(mk):
        mx = 48 + i * (mw + 12)
        round_rect(c, mx, 298, mw, 86, 12, fill=WHITE, stroke=LINE, sw=1)
        c.saveState()
        c.setFillColor(GREEN_BRIGHT)
        c.roundRect(mx, 298, 4, 86, 2, fill=1, stroke=0)
        c.restoreState()
        txt(c, mx + 14, 363, amt, "Jakarta-XB", 14.2, GREEN)
        txt(c, mx + 14, 345, title, "Jakarta-Bold", 9.0, INK)
        para(c, mx + 14, 337, mw - 26, desc, size=7.5, leading=10.2, color=SOFT)

    # --- pipeline from sign-up to payout ---
    txt(c, 48, 278, "FROM SIGN-UP TO PAYOUT  ·  WHICH BUCKET PAYS FOR EACH STEP", "Jakarta-Bold", 8.0, GREEN)
    stages = [
        ("01", "REACH", "Clients and freelancers arrive through Brevo email, content, communities and referrals.", "Tracked: verified sign-ups by source", "Marketing & growth"),
        ("02", "JOIN & VERIFY", "Sign-up, KYC checks, welcome and onboarding email. Support starts in-app.", "Tracked: KYC pass rate, first reply time", "Trust & compliance"),
        ("03", "MATCH", "AI shortlist with a reason on every match. Team projects split the work by role.", "Tracked: time to shortlist, invites accepted", "Technology & AI"),
        ("04", "WORK & ESCROW", "Client funds escrow. Chat, files, tasks and milestones sit in one workspace.", "Tracked: escrow funded, on-time milestones", "Technology & AI"),
        ("05", "RELEASE & PAYOUT", "5% commission at release. 95% reaches the freelancer in INR; withdrawal at ~2% at cost.", "Tracked: release time, email delivery rate", "Working capital"),
    ]
    sw_ = (864 - 4 * 10) / 5
    sy, sh = 94, 172
    for i, (num, name, desc, metric, bucket) in enumerate(stages):
        sx = 48 + i * (sw_ + 10)
        last = i == 4
        round_rect(c, sx, sy, sw_, sh, 13, fill=CARD_DARK if last else WHITE, stroke=CARD_DARK if last else LINE, sw=1)
        txt(c, sx + 14, sy + sh - 27, num, "Jakarta-XB", 14.5, LIME if last else GREEN)
        txt(c, sx + 38, sy + sh - 27, name, "Jakarta-Bold", 8.4, WHITE if last else INK)
        para(c, sx + 14, sy + sh - 38, sw_ - 26, desc, size=8.1, leading=11.3, color=HexColor("#C2D1C7") if last else SOFT)
        round_rect(c, sx + 14, sy + 46, sw_ - 28, 0.6, 0, fill=LINE_DARK if last else LINE, alpha=0.9)
        para(c, sx + 14, sy + 72, sw_ - 26, metric, size=7.2, leading=9.8, color=HexColor("#8FA598") if last else MUTED)
        txt(c, sx + 14, sy + 34, "PAID FROM", "Jakarta-Bold", 6.2, HexColor("#8FA598") if last else MUTED)
        txt(c, sx + 14, sy + 18, bucket, "Jakarta-Bold", 7.8, LIME if last else FOREST)
        if i < 4:
            arrow(c, sx + sw_ + 0.5, sy + sh / 2, sx + sw_ + 9.5, sy + sh / 2, GREEN, 1.1, 3.5)

    round_rect(c, 48, 54, 864, 28, 9, fill=INK)
    txt(c, 62, 63.5, "Every rupee has a job. Unspent working capital rolls forward. Spend is reviewed monthly against this plan.", "Jakarta-Semi", 8.0, WHITE)
    txt(c, 898, 63.5, "Planned allocation, not a guarantee", "Jakarta-Med", 7.4, LIME, "right")


def slide_funds(c, n):
    header(c, n, "Use of Funds", "Where every rupee goes.")

    rows = [
        ("Marketing & growth", "Email tools (Zoho Mail + Brevo), content and launch campaigns, campus and city communities, referral rewards.",
         "1,000 verified freelancers and steady client demand", "₹3,00,000", "30%", LIME),
        ("Technology & AI", "Matching quality, team projects, AI support, mobile experience, analytics, cloud and monitoring.",
         "Faster matching and leaner operations", "₹2,50,000", "25%", GREEN_BRIGHT),
        ("Trust & compliance", "Live payments and payouts, production KYC, one real end-to-end payment test, legal documents, independent security review.",
         "Paid launch live with escrow protected", "₹1,50,000", "15%", SAGE),
        ("Team & operations", "Part-time growth and support associates; contract design and development help.",
         "Always-on onboarding and fast support", "₹1,50,000", "15%", TEAL),
        ("Working capital", "Three-month operating buffer, gateway and cloud costs, plus contingency for delays.",
         "12–18 months of runway", "₹1,50,000", "15%", GOLD),
    ]
    top = 390
    rh = 58
    for i, (title, desc, outcome, amount, pct, color) in enumerate(rows):
        # description is capped at two lines; keep copy short for clean rows
        y = top - i * rh
        round_rect(c, 48, y - rh + 6, 864, rh - 6, 0, fill=WHITE if i % 2 == 0 else HexColor("#F6F9F4"))
        c.saveState()
        c.setFillColor(color)
        c.roundRect(58, y - rh + 20, 4, rh - 34, 2, fill=1, stroke=0)
        c.restoreState()
        txt(c, 74, y - 18, title, "Jakarta-Bold", 11.2, INK)
        para(c, 74, y - 26, 350, desc, size=8.0, leading=11.0, color=SOFT)
        txt(c, 450, y - 16, "12-MONTH OUTCOME", "Jakarta-Bold", 6.5, MUTED)
        para(c, 450, y - 23, 215, outcome, size=8.2, leading=11.0, color=INK)
        txt(c, 892, y - 18, amount, "Jakarta-XB", 14.5, INK, "right")
        txt(c, 892, y - 34, pct + " of round", "Jakarta-Med", 7.6, GREEN, "right")
    round_rect(c, 48, top - 5 * rh + 6, 864, 5 * rh - 6, 0, fill=None, stroke=LINE, sw=1)

    # total strip
    ty = 72
    round_rect(c, 48, ty, 864, 36, 10, fill=CARD_DARK)
    txt(c, 64, ty + 13, "TOTAL PRE-SEED ROUND", "Jakarta-Bold", 8.0, LIME)
    txt(c, 420, ty + 12, "Built for a 12–18 month runway", "Jakarta-Med", 8.4, HexColor("#B9CABF"))
    txt(c, 896, ty + 9, "₹10,00,000", "Jakarta-XB", 18, WHITE, "right")
    txt(c, 48, 50, "Allocation is the planned use of proceeds. Actual spend may shift with operating needs and hiring pace.", "Jakarta", 6.8, MUTED)


def slide_closing(c, n):
    bg_dark(c, cover=False)
    # decorative circle
    c.saveState()
    c.setStrokeColor(LIME)
    c.setStrokeAlpha(0.16)
    c.setLineWidth(1)
    c.circle(820, 280, 230, fill=0, stroke=1)
    c.circle(820, 280, 292, fill=0, stroke=1)
    c.restoreState()

    logo(c, dark=True, x=48, y=505, h=26)
    txt(c, 48, 466, "THE OPPORTUNITY", "Jakarta-Bold", 8.0, LIME)
    txt(c, 48, 424, "India has the talent.", "Jakarta-XB", 32, WHITE)
    txt(c, 48, 385, "It needs a fairer", "Jakarta-XB", 32, WHITE)
    txt(c, 48, 346, "place to work.", "Jakarta-XB", 32, LIME)
    para(c, 48, 316, 520,
         "Growlanzo is incorporated, live and launch-ready. We are raising "
         "<b>₹10 lakh</b> to make every contract safer, faster and more valuable.",
         size=11.2, leading=16.5, color=HexColor("#C8D7CD"))

    # contact tiles
    contact = [
        ("FOUNDER", "Mohammad Miran Khan", "Founder & CEO, Growlanzo"),
        ("WEBSITE", "www.growlanzo.com", "Live product. Open to a walkthrough."),
        ("EMAIL", "hello@growlanzo.com", "Let's build the trust layer together."),
    ]
    y = 196
    for label, main, sub in contact:
        txt(c, 48, y, label, "Jakarta-Bold", 6.9, LIME)
        txt(c, 138, y - 1, main, "Jakarta-Bold", 10.2, WHITE)
        txt(c, 420, y - 1, sub, "Jakarta-Med", 8.2, HexColor("#AFC2B6"))
        c.saveState()
        c.setStrokeColor(WHITE)
        c.setStrokeAlpha(0.12)
        c.line(48, y - 12, 588, y - 12)
        c.restoreState()
        y -= 42

    txt(c, 48, 56, "Thank you.", "Jakarta-XB", 22, LIME)
    txt(c, 178, 58, "Let's make independent work fair.", "Jakarta-Med", 10.2, HexColor("#B9CABF"))

    # founder portrait circle / card right
    cx, cy, cw, ch = 684, 108, 224, 300
    round_rect(c, cx - 8, cy - 8, cw + 8, ch + 8, 24, fill=None, stroke=LIME, sw=1, alpha=0.28)
    round_rect(c, cx, cy, cw, ch, 20, fill=CARD_DARK, stroke=LINE_DARK, sw=1)
    image_cover(c, ASSETS / "founder.jpg", cx + 10, cy + 72, cw - 20, ch - 82, r=14, focus=(0.5, 0.2))
    txt(c, cx + 16, cy + 46, "MOHAMMAD MIRAN KHAN", "Jakarta-Bold", 10.2, WHITE)
    txt(c, cx + 16, cy + 28, "Founder & CEO, Growlanzo", "Jakarta-Med", 8.4, LIME)
    txt(c, cx + 16, cy + 12, "www.growlanzo.com", "Jakarta-Semi", 7.8, HexColor("#A9BBB0"))

    footer(c, n, dark=True, label="Confidential · Growlanzo · 2026")


SLIDES = [
    slide_cover, slide_founder, slide_problem, slide_market, slide_solution, slide_client,
    slide_freelancer, slide_comparison, slide_uniqueness, slide_business, slide_growing,
    slide_scaling, slide_roadmap, slide_ask, slide_money_map, slide_funds, slide_closing,
]


def main():
    c = canvas.Canvas(str(OUT), pagesize=(W, H), pageCompression=1)
    c.setTitle("Growlanzo — Pre-Seed Pitch Deck 2026")
    c.setAuthor("Growlanzo · Mohammad Miran Khan")
    c.setSubject("Growlanzo pre-seed funding proposal: ₹10 lakh")
    c.setCreator("Growlanzo")
    for i, fn in enumerate(SLIDES, 1):
        c.saveState()
        fn(c, i)
        c.restoreState()
        c.showPage()
    c.save()
    print(f"Wrote {OUT} ({OUT.stat().st_size / 1024:.0f} KB), {len(SLIDES)} pages")


if __name__ == "__main__":
    main()
