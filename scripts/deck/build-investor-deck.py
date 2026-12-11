#!/usr/bin/env python3
"""Build the 15-slide Growlanzo investor deck from the live-product screenshots.

Source images: pitch-deck-images/ (1600x900 captures from www.growlanzo.com).
Output: pitch-deck/Growlanzo-Investor-Pitch-Deck.pptx

Run: python3 scripts/deck/build-investor-deck.py
"""
import os
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
IMG = os.path.join(ROOT, "pitch-deck-images")
OUT_DIR = os.path.join(ROOT, "pitch-deck")
OUT = os.path.join(OUT_DIR, "Growlanzo-Investor-Pitch-Deck.pptx")

W, H = 13.333, 7.5
BG = RGBColor(0x06, 0x23, 0x1A)
CARD = RGBColor(0x0B, 0x33, 0x26)
GREEN = RGBColor(0x22, 0xC5, 0x5E)
MINT = RGBColor(0x6E, 0xE7, 0xB7)
WHITE = RGBColor(0xF8, 0xFA, 0xFC)
GREY = RGBColor(0x9C, 0xB3, 0xA9)
DARKGREEN = RGBColor(0x1F, 0x4D, 0x3C)

FONT = "Calibri"


def p(path):
    full = os.path.join(IMG, path)
    if not os.path.exists(full):
        raise SystemExit("missing image: " + full)
    return full


prs = Presentation()
prs.slide_width = Inches(W)
prs.slide_height = Inches(H)
BLANK = prs.slide_layouts[6]


def bg(slide, color=BG):
    shp = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(W), Inches(H))
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def box(slide, x, y, w, h, text, size=14, color=WHITE, bold=False, align=PP_ALIGN.LEFT,
        spacing=1.0, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    lines = text.split("\n")
    for i, line in enumerate(lines):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = align
        para.line_spacing = spacing
        run = para.add_run()
        run.text = line
        run.font.name = FONT
        run.font.size = Pt(size)
        run.font.bold = bold
        run.font.color.rgb = color
    return tb


def bar(slide, x, y, w, color=GREEN, h=0.06):
    shp = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    shp.line.fill.background()
    shp.shadow.inherit = False


def kicker(slide, text, x=0.7, y=0.55):
    box(slide, x, y, 11.9, 0.3, text.upper(), size=11, color=MINT, bold=True)


def heading(slide, text, sub=None, x=0.7, y=0.85, size=32):
    box(slide, x, y, 12.0, 1.0, text, size=size, color=WHITE, bold=True)
    if sub:
        # Keep the subtitle clear of the screenshot cards that start at y=1.94.
        box(slide, x, y + 0.72, 11.6, 0.4, sub, size=14, color=GREY)


def stats(slide, items, x=0.7, y=6.45, w=12.0):
    """items: list of (big, label). Draws 3-4 stat columns."""
    n = len(items)
    col = w / n
    for i, (big, label) in enumerate(items):
        cx = x + i * col
        box(slide, cx, y, col - 0.3, 0.4, big, size=20, color=GREEN, bold=True)
        box(slide, cx, y + 0.38, col - 0.3, 0.3, label, size=10, color=GREY)


def shot(slide, path, x, y, w, h=None, border=True):
    h = h or w * 9 / 16
    if border:
        pad = 0.06
        frame = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x - pad), Inches(y - pad),
            Inches(w + 2 * pad), Inches(h + 2 * pad))
        frame.fill.solid()
        frame.fill.fore_color.rgb = RGBColor(0x18, 0x4A, 0x39)
        frame.line.fill.background()
        frame.shadow.inherit = False
    return slide.shapes.add_picture(p(path), Inches(x), Inches(y), Inches(w), Inches(h))


def footer(slide, n):
    box(slide, 0.7, 7.12, 9.0, 0.25,
        "GROWLANZO · LIVE PRODUCT · REAL DATABASE ROWS", size=9, color=MINT, bold=True)
    box(slide, 11.6, 7.12, 1.0, 0.25, f"{n:02d} / 15", size=9, color=GREY, align=PP_ALIGN.RIGHT)


def bullets(slide, items, x, y, w, size=14.5, gap=0.62):
    for i, (head, body) in enumerate(items):
        yy = y + i * gap
        dot = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(yy + 0.09),
                                     Inches(0.11), Inches(0.11))
        dot.fill.solid()
        dot.fill.fore_color.rgb = GREEN
        dot.line.fill.background()
        dot.shadow.inherit = False
        box(slide, x + 0.28, yy - 0.04, w - 0.28, 0.3, head, size=size, color=WHITE, bold=True)
        if body:
            box(slide, x + 0.28, yy + 0.27, w - 0.28, 0.45, body, size=11.5, color=GREY)


# ── 1 · cover ───────────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
bar(s, 0.8, 1.55, 1.6)
box(s, 0.8, 1.8, 6.4, 0.35, "INVESTOR DECK · DECEMBER 2026", size=12, color=MINT, bold=True)
box(s, 0.8, 2.3, 6.6, 1.6, "Growlanzo", size=64, color=WHITE, bold=True)
box(s, 0.8, 3.5, 6.5, 1.35,
    "India-first freelance marketplace.\nFlat 5%. Escrow first. Merit-based matching.",
    size=20, color=MINT, bold=True, spacing=1.25)
box(s, 0.8, 4.85, 6.2, 1.0,
    "Clients pay ₹0 in platform fees. Freelancers give up 5% only when money is released from escrow. "
    "One live product, both sides, real ₹ rows.",
    size=13, color=GREY, spacing=1.3)
for i, (big, label) in enumerate([("5%", "flat commission"), ("₹0", "client fee"), ("100%", "merit ranking")]):
    cx = 0.8 + i * 2.1
    box(s, cx, 6.05, 2.0, 0.4, big, size=24, color=GREEN, bold=True)
    box(s, cx, 6.45, 2.0, 0.3, label, size=10.5, color=GREY)
shot(s, "3-pitch-deck-v3/01-homepage.png", 7.35, 1.75, 5.3)
box(s, 7.35, 4.95, 5.3, 0.3, "LIVE PUBLIC SITE · www.growlanzo.com", size=10, color=MINT, bold=True)
footer(s, 1)

# ── 2 · problem ─────────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "The problem")
heading(s, "Freelance work runs on hope, not proof",
        "Clients cannot see who is good. Freelancers cannot see who will pay.")
bullets(s, [
    ("High take rates eat the work", "Fiverr takes 20% of every order. Upwork takes 0–15%. On a ₹50,000 job that is up to ₹10,000 gone."),
    ("No escrow, no trust", "Work starts before money is locked. Late payment and scope fights are the top reasons deals die."),
    ("Proposals are noise", "A client gets dozens of bids sorted by arrival, not by fit. The loudest proposal wins, not the best one."),
    ("Team hiring is manual", "A client needing a designer, a writer and a developer runs three separate deals with three risks."),
], 0.75, 2.3, 7.6, size=14, gap=0.88)
shot(s, "3-pitch-deck-v3/05-pricing.png", 8.85, 2.25, 3.8)
box(s, 0.75, 5.95, 7.6, 0.3, "Sources: Fiverr Help Center, Upwork Freelancer Service Fee (checked Dec 2026).",
    size=9, color=GREY)
stats(s, [("20%", "Fiverr seller fee"), ("0–15%", "Upwork fee"), ("₹10,000", "lost on a ₹50,000 job")])

# ── 3 · solution ────────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "What we built")
heading(s, "Safe money, fair ranking, one product",
        "Four rules sit in the database, not in a slide.")
box(s, 0.75, 2.2, 5.5, 0.3, "1 · FLAT 5%", size=12, color=GREEN, bold=True)
box(s, 0.75, 2.5, 5.4, 0.5, "Withheld from the payout. Never added at checkout.", size=12, color=GREY)
box(s, 0.75, 3.15, 5.5, 0.3, "2 · ESCROW FIRST", size=12, color=GREEN, bold=True)
box(s, 0.75, 3.45, 5.4, 0.5, "The client funds the contract before work starts.", size=12, color=GREY)
box(s, 0.75, 4.1, 5.5, 0.3, "3 · MERIT MATCHING", size=12, color=GREEN, bold=True)
box(s, 0.75, 4.4, 5.4, 0.5, "No paid ranking. Score comes from skills, budget, fit.", size=12, color=GREY)
box(s, 0.75, 5.05, 5.5, 0.3, "4 · ONE LEDGER, TWO ROLES", size=12, color=GREEN, bold=True)
box(s, 0.75, 5.35, 5.4, 0.5, "Client and freelancer see the same ₹ numbers.", size=12, color=GREY)
shot(s, "3-pitch-deck-v3/composites/c02-overview.png", 6.6, 2.15, 6.0)
box(s, 6.6, 5.65, 6.0, 0.3, "₹3,00,000 client wallet · ₹55,100 freelancer earnings · same ledger", size=10.5, color=MINT)
stats(s, [("5%", "commission"), ("₹0", "client fee"), ("₹199", "optional Pro"), ("25", "candidates in the AI pass")])

# ── 4 · client side ─────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Client side")
heading(s, "The client control room", "Spend, matches, escrow and live contracts on one screen.")
shot(s, "1-admin-and-product/13-client-dashboard.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "WHAT THE CLIENT SEES", size=11, color=MINT, bold=True)
for i, t in enumerate(["₹60,000 total spent", "2 active projects", "3 active contracts", "₹0 platform fee paid"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "Every figure is read from the database. Nothing is typed into the UI.",
    size=11, color=GREY)
stats(s, [("₹60,000", "spent"), ("2", "active projects"), ("3", "active contracts"), ("₹0", "client fee")])

# ── 5 · freelancer side ─────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Freelancer side")
heading(s, "The same money, seen from both sides",
        "Earnings, available balance and the exact fee on every contract.")
shot(s, "1-admin-and-product/17-freelancer-dashboard.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "WHAT THE FREELANCER SEES", size=11, color=MINT, bold=True)
for i, t in enumerate(["₹64,600 earned this month", "2 active contracts", "0 pending proposals", "5 AI matches"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "No hidden deductions. The 5% is shown as its own line.",
    size=11, color=GREY)
stats(s, [("₹64,600", "earned"), ("2", "active contracts"), ("5", "AI matches"), ("INR", "native wallet")])

# ── 6 · post a brief ────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Demand")
heading(s, "A fixed brief in one screen", "Title, budget, category, skills. The budget stays fixed.")
shot(s, "3-pitch-deck-v3/11-client-post-project.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "WHY IT MATTERS", size=11, color=MINT, bold=True)
for i, t in enumerate(["₹0 to post a project", "Budget ₹500 – ₹1,00,000", "AI scope hints at post time", "One screen: title, budget, skills"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "Fixed price removes the biggest source of disputes: the clock.",
    size=11, color=GREY)
stats(s, [("₹0", "cost to post"), ("₹500–₹1,00,000", "budget range"), ("1", "screen to post"), ("0", "fees")])

# ── 7 · AI matching ─────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Matching")
heading(s, "Ranked by fit, with the reason shown", "Deterministic score first. AI can refine it, never buy it.")
shot(s, "3-pitch-deck-v3/12-client-ai-matching.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "SCORE WEIGHTS", size=11, color=MINT, bold=True)
# Weights copied from src/lib/aiMatching.ts (categoryScore 45, skillScore 20,
# expScore 15, budgetScore 12, availabilityScore 8). Reputation is NOT a factor.
for i, (n, t) in enumerate([("45%", "category match"), ("20%", "skill overlap"), ("15%", "experience fit"),
                            ("12%", "budget fit"), ("8%", "availability")]):
    box(s, 8.55, 2.4 + i * 0.4, 0.85, 0.3, n, size=12.5, color=GREEN, bold=True)
    box(s, 9.35, 2.4 + i * 0.4, 2.8, 0.3, t, size=12, color=WHITE)
box(s, 8.55, 4.75, 3.6, 0.9, "Top 25 go to the AI pass. No key or a timeout falls back to the score above.",
    size=11, color=GREY)
stats(s, [("98 / 74 / 63 / 57", "live match scores"), ("4", "shortlisted"), ("60/min", "per-project cap"), ("Free", "for clients")])

# ── 8 · proposals ───────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Hiring")
heading(s, "Five proposals instead of forty", "Status changes reach both sides without a refresh.")
shot(s, "3-pitch-deck-v3/14-client-proposals.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "ON THIS BRIEF", size=11, color=MINT, bold=True)
for i, t in enumerate(["5 proposals received", "₹12,000 – ₹60,000 bid range", "2 accepted", "1 already hired"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "One pending proposal per freelancer per project. No spam bidding.",
    size=11, color=GREY)
stats(s, [("5", "proposals"), ("2", "accepted"), ("₹12k–₹60k", "bid range"), ("1", "pending max")])

# ── 9 · escrow + 5% ─────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Money flow")
heading(s, "Escrow releases, and the 5% is taken there",
        "₹58,000 contract: ₹2,900 platform fee, ₹55,100 to the freelancer.")
shot(s, "3-pitch-deck-v3/composites/c06-escrow.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "SERVER-SIDE GUARDS", size=11, color=MINT, bold=True)
for i, t in enumerate(["Amount derived in the database", "Release only through one RPC", "Escrow frozen on dispute", "Invoice written per release"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "The client never sends an amount the server trusts.",
    size=11, color=GREY)
stats(s, [("₹58,000", "contract value"), ("₹2,900", "5% fee"), ("₹55,100", "paid out"), ("₹0", "added at checkout")])

# ── 10 · workspace + realtime ───────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Delivery")
heading(s, "Work happens in one thread, in real time",
        "Chat, files, milestones and escrow state share one contract page.")
shot(s, "3-pitch-deck-v3/composites/c08-workspace.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "LIVE BEHAVIOUR", size=11, color=MINT, bold=True)
for i, t in enumerate(["4 messages in the thread", "Files up to 25MB", "12 unread for the client", "9 unread for the freelancer"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "Money events reach both inboxes without a page reload.",
    size=11, color=GREY)
stats(s, [("1", "shared thread"), ("25MB", "file limit"), ("12 / 9", "unread events"), ("0", "refreshes needed")])

# ── 11 · admin console ──────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Operations")
heading(s, "The operator console is already live",
        "Users, contracts, payments, disputes, payouts and reports in one place.")
shot(s, "1-admin-and-product/01-admin-overview.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "ON THE LIVE SITE", size=11, color=MINT, bold=True)
for i, t in enumerate(["25 users across both roles", "₹19,850 commission booked", "4 live contracts, 4 completed", "0 flagged projects"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 3.6, 0.9, "Every panel reads live production tables. Access is guarded on the server.",
    size=11, color=GREY)
stats(s, [("25", "live users"), ("₹19,850", "commission"), ("4", "live contracts"), ("0", "open disputes")])

# ── 12 · team projects ──────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Team projects")
heading(s, "One project, many roles, separate escrows",
        "Each role is its own contract. 5% is charged per seat.")
shot(s, "1-admin-and-product/16-client-team-project.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "WHY IT IS SAFE", size=11, color=MINT, bold=True)
for i, t in enumerate(["One dispute cannot freeze another seat", "Each seat has its own escrow", "Per-role match % for the client", "Whole squad on one screen"]):
    box(s, 8.55, 2.45 + i * 0.55, 3.6, 0.3, "· " + t, size=12.5, color=WHITE)
box(s, 8.55, 4.9, 4.1, 0.9, "Each role is its own contract, so 5% is charged per seat.",
    size=11, color=GREY)
stats(s, [("6", "roles in one project"), ("1 : 1", "role to contract"), ("5%", "per contract"), ("0", "shared risk")])

# ── 13 · business model ─────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Business model")
heading(s, "Revenue only when the freelancer gets paid",
        "Three lines: commission, subscription, withdrawal fee.")
shot(s, "3-pitch-deck-v3/composites/c10-profile.png", 0.7, 2.0, 7.6)
box(s, 8.55, 2.05, 3.6, 0.3, "UNIT ECONOMICS", size=11, color=MINT, bold=True)
for i, (n, t) in enumerate([("5%", "of GMV, from the payout"), ("₹199", "Pro, optional per month"),
                            ("~2%", "withdrawal, at cost"), ("₹0", "client fee, ever")]):
    box(s, 8.55, 2.4 + i * 0.6, 0.85, 0.3, n, size=12.5, color=GREEN, bold=True)
    box(s, 9.35, 2.4 + i * 0.6, 2.8, 0.3, t, size=12, color=WHITE)
box(s, 8.55, 4.95, 3.6, 0.9, "₹1,00,000 GMV = ₹5,000 revenue. Cost per deal: gateway only.",
    size=11, color=GREY)
stats(s, [("₹1,00,000", "GMV example"), ("₹5,000", "revenue at 5%"), ("₹199", "Pro add-on"), ("₹0", "cost to the client")])

# ── 14 · growth ─────────────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Growth loops")
heading(s, "Growth loops that keep supply warm",
        "All three are live in the app, capped and honest.")
shot(s, "2-beta-learning/05-contests.png", 0.7, 2.05, 4.95)
shot(s, "2-beta-learning/01-freelancer-courses.png", 6.65, 2.05, 4.95)
box(s, 0.7, 5.0, 11.4, 0.3, "REFERRALS · CONTESTS · SKILL COURSES", size=11, color=MINT, bold=True)
box(s, 0.7, 5.4, 5.4, 0.3, "5 Grow Coins per settled contract", size=13, color=WHITE, bold=True)
box(s, 0.7, 5.72, 5.4, 0.3, "Paid to both sides only after money is released.", size=11, color=GREY)
box(s, 0.7, 6.02, 5.4, 0.3, "199 coins = 1 month Pro · cash-out marked coming soon", size=11, color=GREY)
box(s, 6.65, 5.4, 5.4, 0.3, "6 learning tracks, 3 modules each", size=13, color=WHITE, bold=True)
box(s, 6.65, 5.72, 5.4, 0.3, "Progress is written only by server RPCs.", size=11, color=GREY)
stats(s, [("5", "coins per contract"), ("199", "coins = 1 month"), ("6", "learning tracks"), ("199 / 100", "monthly coin cap")])

# ── 15 · roadmap + ask ──────────────────────────────────────────────────────
s = prs.slides.add_slide(BLANK)
bg(s)
kicker(s, "Next 12 months")
heading(s, "What we do next, and what we need",
        "The product is live. The money rails are the last gate.")
box(s, 0.75, 2.2, 5.7, 0.3, "ROADMAP", size=12, color=MINT, bold=True)
bullets(s, [
    ("Q1 · Live payments", "Razorpay test-mode deal, then production capture."),
    ("Q1 · Payouts", "RazorpayX transfer account, 2% fee at cost."),
    ("Q2 · KYC", "Surepass production token, ID checks at payout."),
    ("Q2 · Supply", "200 vetted freelancers in 3 categories."),
], 0.75, 2.55, 5.7, size=13, gap=0.72)
box(s, 6.9, 2.2, 5.7, 0.3, "HONEST CAVEATS", size=12, color=MINT, bold=True)
for i, t in enumerate(["Live card capture has not run end to end yet.",
                       "Payouts are the open launch blocker.",
                       "KYC runs in development mode today.",
                       "Marketplace supply is still small."]):
    box(s, 6.9, 2.6 + i * 0.48, 5.7, 0.3, "· " + t, size=12, color=GREY)
box(s, 6.9, 4.6, 5.7, 0.3, "THE ASK", size=12, color=MINT, bold=True)
box(s, 6.9, 4.95, 5.7, 0.8, "Capital for payments, payouts and supply.\nNumbers are open for discussion.",
    size=14, color=WHITE, bold=True, spacing=1.2)
bar(s, 0.75, 6.05, 2.0)
box(s, 0.75, 6.25, 8.0, 0.35, "Growlanzo · flat 5% · escrow first · merit-based matching",
    size=13, color=MINT, bold=True)
footer(s, 15)

os.makedirs(OUT_DIR, exist_ok=True)
prs.save(OUT)
print("saved:", OUT)
print("slides:", len(prs.slides.__iter__.__self__._sldIdLst))
