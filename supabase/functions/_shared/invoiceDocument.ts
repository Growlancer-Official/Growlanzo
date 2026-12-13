// Shared invoice document builders (PDF + HTML) used by the `invoice` function.
//
// Pure rendering: no database, no Deno.env, no request objects. The handler
// passes an invoice row, both participant profiles and the platform_revenue row;
// every amount comes from those rows so the document can never disagree with
// the ledger.

import { PDFDocument, StandardFonts, rgb } from 'https://esm.sh/pdf-lib@1.17.1'
import fontkit from 'https://esm.sh/@pdf-lib/fontkit@1.1.1'
import { invoiceFontBold, invoiceFontRegular } from './invoiceFonts.ts'

export const BRAND = {
  name: 'Growlanzo',
  tagline: 'India-first freelance marketplace · fixed budgets, escrow-protected',
  site: 'www.growlanzo.com',
  support: 'support@growlanzo.com',
}

const INK = rgb(0.06, 0.09, 0.16)
const SOFT = rgb(0.39, 0.45, 0.55)
const LINE = rgb(0.88, 0.91, 0.94)
const PAPER = rgb(1, 1, 1)
const DARK = rgb(0.043, 0.137, 0.102)
const GREEN = rgb(0.063, 0.525, 0.122)
const MINT = rgb(0.85, 0.96, 0.87)
const MINT_INK = rgb(0.04, 0.35, 0.08)

export type InvoiceRow = Record<string, unknown>

export function esc(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function currencyOf(invoice: InvoiceRow): string {
  const c = String(invoice.currency || 'INR').toUpperCase()
  return ['INR', 'USD', 'EUR', 'GBP'].includes(c) ? c : 'INR'
}

export function fmt(n: number | string | null | undefined, currency: string): string {
  const v = Number(n || 0)
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(v)
}

export function longDate(value: unknown): string {
  const d = value ? new Date(String(value)) : new Date()
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
}

export function timestamp(value: unknown): string {
  const d = value ? new Date(String(value)) : new Date()
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  })
}

/** Split the contract so the client total and the freelancer net are both explicit. */
export function moneySplit(invoice: InvoiceRow, revenue: InvoiceRow | null) {
  const currency = currencyOf(invoice)
  const contractAmount = Number(invoice.subtotal ?? invoice.total ?? 0)
  const total = Number(invoice.total ?? contractAmount)
  const freelancerNet = Number(invoice.freelancer_amount ?? revenue?.freelancer_amount ?? 0)
  const revenueFee = Number(revenue?.platform_fee ?? 0)
  const invoiceFee = Number(invoice.platform_fee ?? 0)
  // Commission is withheld from the payout, so the invoice row may carry 0 in
  // `platform_fee` while `platform_revenue` holds the recognised 5%. Derive it
  // from the split first, then fall back to the ledger row.
  const derived = Math.max(0, Math.round((contractAmount - freelancerNet) * 100) / 100)
  const fee = Math.max(invoiceFee, revenueFee, derived)
  return {
    currency,
    contractAmount,
    total,
    freelancerNet: freelancerNet || Math.max(0, contractAmount - fee),
    fee,
    feeRate: contractAmount > 0 ? Math.round((fee / contractAmount) * 1000) / 10 : 0,
  }
}

export type InvoiceModel = ReturnType<typeof buildModel>

export function buildModel(invoice: InvoiceRow, client: InvoiceRow, freelancer: InvoiceRow, revenue: InvoiceRow | null) {
  const split = moneySplit(invoice, revenue)
  const company = String(client.company_name || '').trim()
  return {
    invoiceNumber: String(invoice.invoice_number || '—'),
    status: String(invoice.status || 'issued').toLowerCase(),
    issuedAt: invoice.issued_at || invoice.created_at,
    paidAt: invoice.paid_at,
    paymentMethod: String(invoice.payment_method || 'escrow')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase()),
    projectTitle: String(invoice.project_title || 'Contract work'),
    contractId: String(invoice.contract_id || ''),
    clientName: String(client.name || 'Client'),
    clientCompany: company,
    clientEmail: String(client.email || ''),
    clientGst: String(client.gst_number || '').trim(),
    freelancerName: String(freelancer.name || 'Freelancer'),
    freelancerEmail: String(freelancer.email || ''),
    currency: split.currency,
    contractAmount: split.contractAmount,
    total: split.total,
    fee: split.fee,
    feeRate: split.feeRate,
    freelancerNet: split.freelancerNet,
  }
}

// ─── PDF ────────────────────────────────────────────────────────────────────

function wrap(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, maxWidth: number): string[] {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let line = ''
  // Break a single token (e.g. a long email address) that is wider than the
  // column so it cannot overflow into a neighbouring column. Prefer a natural
  // break point (@, ., -, _) so the split does not leave a tiny remainder.
  const breakWord = (word: string) => {
    // Try to split at the last separator that keeps the first part in column.
    const seps = ['@', '.', '-', '_']
    let splitAt = -1
    for (const sep of seps) {
      const idx = word.lastIndexOf(sep)
      if (idx > 0) {
        const part = word.slice(0, idx + 1)
        if (font.widthOfTextAtSize(part, size) <= maxWidth && (splitAt === -1 || part.length > splitAt)) {
          splitAt = idx + 1
        }
      }
    }
    if (splitAt > 0 && splitAt < word.length) {
      lines.push(word.slice(0, splitAt))
      const rest = word.slice(splitAt)
      if (font.widthOfTextAtSize(rest, size) > maxWidth) breakWord(rest)
      else if (rest) lines.push(rest)
      return
    }
    // Fall back to character-by-character breaking.
    let chunk = ''
    for (const ch of word) {
      const next = chunk + ch
      if (font.widthOfTextAtSize(next, size) <= maxWidth) {
        chunk = next
      } else {
        if (chunk) lines.push(chunk)
        chunk = ch
      }
    }
    if (chunk) lines.push(chunk)
  }
  for (const word of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      if (line) { lines.push(line); line = '' }
      breakWord(word)
      line = ''
      continue
    }
    const next = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      line = next
    } else {
      if (line) lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

export async function renderInvoicePdf(m: InvoiceModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89]) // A4 portrait
  const W = page.getWidth()
  const H = page.getHeight()
  const M = 48
  const contentW = W - M * 2

  // Standard PDF fonts are WinAnsi-only and cannot encode ₹. Embed a subset of
  // DejaVu Sans (ASCII + ₹ + typographic punctuation, ~30 KB) so every amount
  // prints correctly. If embedding ever fails, fall back to Helvetica and spell
  // the currency as "INR" rather than emitting a broken glyph.
  let regular
  let bold
  let italic
  let unicode = true
  try {
    doc.registerFontkit(fontkit)
    const decode = (b64: string) => {
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return bytes
    }
    regular = await doc.embedFont(decode(invoiceFontRegular), { subset: true })
    bold = await doc.embedFont(decode(invoiceFontBold), { subset: true })
    italic = regular
  } catch (fontError) {
    console.error('Invoice font embed failed, falling back to Helvetica:', fontError)
    unicode = false
    regular = await doc.embedFont(StandardFonts.Helvetica)
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
    italic = await doc.embedFont(StandardFonts.HelveticaOblique)
  }

  const clean = (value: string) => (unicode ? value : value.replace(/₹/g, 'INR '))
  const text = (value: string, x: number, y: number, opts: { size?: number; font?: typeof regular; color?: ReturnType<typeof rgb> } = {}) => {
    page.drawText(clean(value), { x, y, size: opts.size ?? 9, font: opts.font ?? regular, color: opts.color ?? INK })
  }
  const rightText = (value: string, xRight: number, y: number, opts: { size?: number; font?: typeof regular; color?: ReturnType<typeof rgb> } = {}) => {
    const f = opts.font ?? regular
    const s = opts.size ?? 9
    const shown = clean(value)
    page.drawText(shown, { x: xRight - f.widthOfTextAtSize(shown, s), y, size: s, font: f, color: opts.color ?? INK })
  }
  const label = (value: string, x: number, y: number) => {
    page.drawText(value.toUpperCase(), { x, y, size: 7.2, font: bold, color: SOFT })
  }

  doc.setTitle(`Invoice ${m.invoiceNumber} · ${BRAND.name}`)
  doc.setAuthor(BRAND.name)
  doc.setSubject(`Invoice for ${m.projectTitle}`)
  doc.setProducer('Growlanzo')

  // Brand header
  page.drawRectangle({ x: 0, y: H - 148, width: W, height: 148, color: DARK })
  page.drawRectangle({ x: 0, y: H - 148, width: W, height: 4, color: GREEN })
  page.drawText(BRAND.name, { x: M, y: H - 68, size: 27, font: bold, color: PAPER })
  page.drawText(clean(BRAND.tagline), { x: M, y: H - 87, size: 8.3, font: regular, color: rgb(0.73, 0.94, 0.72) })
  page.drawText(clean('Escrow-protected · Flat 5% only when paid'), { x: M, y: H - 101, size: 8.3, font: regular, color: rgb(0.6, 0.8, 0.64) })

  page.drawText('INVOICE', { x: W - M - bold.widthOfTextAtSize('INVOICE', 8.5), y: H - 56, size: 8.5, font: bold, color: rgb(0.73, 0.94, 0.72) })
  page.drawText(m.invoiceNumber, { x: W - M - bold.widthOfTextAtSize(m.invoiceNumber, 17), y: H - 76, size: 17, font: bold, color: PAPER })
  const issuedLine = `Issued ${longDate(m.issuedAt)}`
  page.drawText(issuedLine, { x: W - M - regular.widthOfTextAtSize(issuedLine, 8.5), y: H - 92, size: 8.5, font: regular, color: rgb(0.78, 0.87, 0.8) })

  // Status pill
  const paid = m.status === 'paid'
  const statusLabel = paid ? 'PAID' : m.status.toUpperCase()
  const pillW = Math.max(52, bold.widthOfTextAtSize(statusLabel, 8) + 22)
  const pillX = W - M - pillW
  const pillY = H - 122
  page.drawRectangle({ x: pillX, y: pillY, width: pillW, height: 19, color: paid ? GREEN : rgb(0.98, 0.75, 0.14), borderColor: paid ? GREEN : rgb(0.85, 0.6, 0.05), borderWidth: 0.6 })
  page.drawText(statusLabel, { x: pillX + (pillW - bold.widthOfTextAtSize(statusLabel, 8)) / 2, y: pillY + 6, size: 8, font: bold, color: PAPER })

  // Parties
  const top = H - 186
  const colW = contentW / 3
  label('Billed to', M, top)
  const billedLines = [m.clientCompany || m.clientName, ...(m.clientCompany ? [m.clientName] : []), m.clientEmail, m.clientGst ? `GSTIN ${m.clientGst}` : ''].filter(Boolean)
  let by = top - 15
  billedLines.slice(0, 4).forEach((line, i) => {
    const isName = i === 0
    const wrapped = wrap(line, isName ? bold : regular, isName ? 10.5 : 8.6, colW - 8)
    wrapped.forEach((w, wi) => {
      text(w, M, by, { size: isName && wi === 0 ? 10.5 : 8.6, font: isName && wi === 0 ? bold : regular, color: isName && wi === 0 ? INK : SOFT })
      by -= 12
    })
  })
  const billedBottom = by

  label('Payment to', M + colW, top)
  let payY = top - 15
  const payNameLines = wrap(m.freelancerName, bold, 10.5, colW - 8)
  payNameLines.forEach((w) => { text(w, M + colW, payY, { size: 10.5, font: bold }); payY -= 12 })
  const payEmailLines = wrap(m.freelancerEmail || 'Growlanzo verified freelancer', regular, 8.6, colW - 8)
  payEmailLines.forEach((w) => { text(w, M + colW, payY, { size: 8.6, color: SOFT }); payY -= 11 })
  const payBottom = payY

  label('Invoice details', M + colW * 2, top)
  const detailRows: Array<[string, string]> = [
    ['Issued', longDate(m.issuedAt)],
    ['Contract', m.contractId ? m.contractId.slice(0, 8).toUpperCase() : '—'],
    ['Method', m.paymentMethod.replace(/_/g, ' ')],
  ]
  let dy = top - 15
  detailRows.forEach(([k, v]) => {
    text(k, M + colW * 2, dy, { size: 8.4, color: SOFT })
    rightText(v, W - M, dy, { size: 8.4, font: bold })
    dy -= 13
  })
  const detailBottom = dy

  const partiesBottom = Math.min(billedBottom, payBottom, detailBottom)
  // Line items table
  let y = partiesBottom - 24
  page.drawRectangle({ x: M, y: y - 4, width: contentW, height: 24, color: rgb(0.96, 0.97, 0.98) })
  page.drawText('DESCRIPTION', { x: M + 10, y: y + 4, size: 7.4, font: bold, color: SOFT })
  rightText('AMOUNT', W - M - 10, y + 4, { size: 7.4, font: bold, color: SOFT })

  y -= 18
  const titleLines = wrap(m.projectTitle, bold, 10.5, contentW - 120).slice(0, 2)
  titleLines.forEach((line, i) => text(line, M + 10, y - i * 13, { size: 10.5, font: bold }))
  const subY = y - titleLines.length * 13
  text(`Escrow release · fixed project budget · ${m.currency}`, M + 10, subY, { size: 8.4, color: SOFT })
  rightText(fmt(m.contractAmount, m.currency), W - M - 10, y, { size: 10.5, font: bold })
  y = subY - 16
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: LINE })

  // Totals
  const boxW = 246
  const x0 = W - M - boxW
  y -= 20
  const row = (k: string, v: string, opts: { bold?: boolean; color?: ReturnType<typeof rgb> } = {}) => {
    text(k, x0, y, { size: 9.2, font: opts.bold ? bold : regular, color: opts.color ?? SOFT })
    rightText(v, W - M, y, { size: 9.2, font: opts.bold ? bold : regular, color: opts.color ?? INK })
    y -= 17
  }
  row('Contract amount', fmt(m.contractAmount, m.currency))
  row(`Platform fee (${m.feeRate || 5}%) — withheld from payout`, `- ${fmt(m.fee, m.currency)}`, { color: GREEN })
  row('Freelancer net payout', fmt(m.freelancerNet, m.currency))
  page.drawLine({ start: { x: x0, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 1.2, color: GREEN })
  y -= 6
  row('Total billed to client', fmt(m.total, m.currency), { bold: true })
  const noteLines = wrap('The client pays exactly the agreed amount. The 5% commission is not added at checkout.', italic, 7.6, boxW)
  noteLines.forEach((line, i) => {
    page.drawText(line, { x: x0, y: y - 2 - i * 10, size: 7.6, font: italic, color: SOFT })
  })

  // Payment record
  const py = y - 24 - noteLines.length * 10 - 34
  page.drawRectangle({ x: M, y: py, width: contentW, height: 62, color: rgb(0.97, 0.995, 0.97), borderColor: MINT, borderWidth: 1 })
  page.drawText('PAYMENT RECORD', { x: M + 12, y: py + 46, size: 7.4, font: bold, color: MINT_INK })
  const statusText = paid ? 'Paid in full' : m.status
  text(`${statusText} · ${m.paymentMethod}`, M + 12, py + 30, { size: 9.6, font: bold })
  text(`Settled ${longDate(m.paidAt || m.issuedAt)} · Reference ${m.invoiceNumber}`, M + 12, py + 15, { size: 8.4, color: SOFT })
  rightText(`Downloaded ${timestamp(new Date())}`, W - M - 12, py + 46, { size: 7.6, color: SOFT })

  // Gateway cost disclosure: the processor's real fee is shown, and it is clear
  // that Growlanzo absorbs it instead of hiding it in the client total.
  const gwTop = py - 26
  page.drawText('PAYMENT GATEWAY (TRANSPARENCY)', { x: M, y: gwTop, size: 7.2, font: bold, color: SOFT })
  const gatewayLines = /razorpay/i.test(m.paymentMethod)
    ? [
        'Processed by Razorpay. Razorpay charges a standard domestic fee of 2% + 18% GST on the transaction amount (about 2.36%).',
        'Growlanzo absorbs this gateway cost: it is not added to the total billed to the client and not deducted from the freelancer payout.',
      ]
    : [
        `Processed by ${m.paymentMethod}. Payment gateway fees are absorbed by Growlanzo.`,
        'They are not added to the total billed to the client and not deducted from the freelancer payout.',
      ]
  let gy = gwTop - 13
  gatewayLines.forEach((line) => {
    for (const part of wrap(line, regular, 8.2, contentW)) {
      text(part, M, gy, { size: 8.2, color: SOFT })
      gy -= 11.5
    }
  })

  // Support / scope note keeps the page self-explanatory without inventing tax claims.
  const supportTop = gy - 10
  page.drawText('ABOUT THIS INVOICE', { x: M, y: supportTop, size: 7.2, font: bold, color: SOFT })
  const supportLines = [
    `Covers one escrow release for contract ${m.contractId ? m.contractId.slice(0, 8).toUpperCase() : '—'} — the agreed fixed project budget, not an hourly estimate.`,
    'The platform fee is withheld from the freelancer payout and is never added to the client total.',
    `Questions or disputes: ${BRAND.support} (include the invoice number). Disputes stay inside the contract workspace.`,
  ]
  let sy = supportTop - 14
  supportLines.forEach((line) => {
    for (const part of wrap(line, regular, 8.2, contentW)) {
      text(part, M, sy, { size: 8.2, color: SOFT })
      sy -= 11.5
    }
  })

  // Footer
  const fy = 74
  page.drawLine({ start: { x: M, y: fy + 22 }, end: { x: W - M, y: fy + 22 }, thickness: 0.8, color: LINE })
  page.drawText(BRAND.name, { x: M, y: fy + 6, size: 9, font: bold })
  page.drawText(`${BRAND.site} · ${BRAND.support}`, { x: M, y: fy - 6, size: 8, font: regular, color: SOFT })
  const footRight = 'Computer-generated invoice'
  page.drawText(footRight, { x: W - M - regular.widthOfTextAtSize(footRight, 8), y: fy + 6, size: 8, color: SOFT })
  const footRight2 = `Amounts in ${m.currency} · Page 1 of 1`
  page.drawText(footRight2, { x: W - M - regular.widthOfTextAtSize(footRight2, 8), y: fy - 6, size: 8, color: SOFT })

  return await doc.save()
}

// ─── HTML preview (same model, print-friendly) ─────────────────────────────

export function renderInvoiceHtml(m: InvoiceModel): string {
  const paid = m.status === 'paid'
  const row = (k: string, v: string, cls = '') => `<div class="row ${cls}"><span>${esc(k)}</span><span>${esc(v)}</span></div>`
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Invoice ${esc(m.invoiceNumber)} — Growlanzo</title>
<style>
  *{box-sizing:border-box;margin:0}
  @page{size:A4;margin:0}
  body{font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#eef2f7;color:#0f172a;padding:28px 12px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .sheet{max-width:780px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 10px 36px rgba(15,23,42,.10)}
  .head{position:relative;display:flex;justify-content:space-between;gap:16px;padding:34px 38px 22px;color:#fff}
  .head:before{content:'';position:absolute;inset:0;background:linear-gradient(120deg,#0b1f17 0%,#104a1a 60%,#14861f 100%)}
  .head>*{position:relative;z-index:1}
  .brand{font-size:25px;font-weight:800;letter-spacing:-.5px}
  .brand-tag{font-size:11px;color:#bbefb4;opacity:.9;margin-top:3px}
  .inv-block{text-align:right}
  .inv-label{font-size:10px;text-transform:uppercase;letter-spacing:.14em;color:#bbefb4}
  .inv-no{font-size:18px;font-weight:800;margin-top:2px}
  .inv-date{font-size:11px;color:#ddf7d9;opacity:.92;margin-top:4px}
  .badge{display:inline-block;margin-top:9px;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:800;text-transform:uppercase;background:${paid ? '#ddf7d9;color:#10591a' : '#fef3c7;color:#92400e'}}
  .body{padding:26px 38px 30px}
  .meta{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-bottom:24px}
  .meta h4{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;margin-bottom:6px}
  .meta p{font-size:13.5px;font-weight:700;overflow-wrap:anywhere;word-break:break-word}
  .meta small{display:block;font-size:11.5px;color:#64748b;margin-top:3px;overflow-wrap:anywhere;word-break:break-word}
  table{width:100%;border-collapse:collapse;margin-bottom:18px}
  th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8;padding:9px 10px;border-bottom:1px solid #e2e8f0}
  td{padding:12px 10px;font-size:13.5px;border-bottom:1px solid #f1f5f9}
  td.num,th.num{text-align:right}
  .totals{margin-left:auto;width:330px}
  .row{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;font-size:13.5px;color:#475569}
  .row span{overflow-wrap:anywhere;word-break:break-word}
  .row.fee{color:#14861f;font-weight:600}
  .row.total{border-top:2px solid #14861f;margin-top:6px;padding-top:12px;font-weight:800;font-size:16px;color:#0f172a}
  .note{margin:8px 0 0 auto;width:330px;font-size:11px;color:#64748b;font-style:italic;text-align:right}
  .pay{margin-top:18px;border:1px solid #d9f2dd;background:#f7fef8;border-radius:10px;padding:12px 14px}
  .pay b{display:block;font-size:13px;margin:3px 0}
  .pay span{font-size:11.5px;color:#64748b}
  .gw{margin-top:12px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:10px;padding:11px 14px}
  .gw span{font-size:9.5px;text-transform:uppercase;letter-spacing:.09em;color:#94a3b8;font-weight:700}
  .gw p{margin-top:4px;font-size:11.5px;color:#64748b;line-height:1.5}
  .foot{padding:16px 38px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
  @media print{body{background:#fff;padding:0}.sheet{box-shadow:none;border-radius:0;max-width:100%}}
</style></head>
<body><div class="sheet">
  <div class="head">
    <div><div class="brand">Growlanzo</div><div class="brand-tag">${esc(BRAND.tagline)}</div></div>
    <div class="inv-block">
      <div class="inv-label">Invoice</div>
      <div class="inv-no">${esc(m.invoiceNumber)}</div>
      <div class="inv-date">Issued ${esc(longDate(m.issuedAt))}</div>
      <div class="badge">${esc(m.status)}</div>
    </div>
  </div>
  <div class="body">
    <div class="meta">
      <div><h4>Billed to</h4><p>${esc(m.clientCompany || m.clientName)}</p>${m.clientCompany ? `<small>${esc(m.clientName)}</small>` : ''}<small>${esc(m.clientEmail)}</small>${m.clientGst ? `<small>GSTIN ${esc(m.clientGst)}</small>` : ''}</div>
      <div><h4>Payment to</h4><p>${esc(m.freelancerName)}</p><small>${esc(m.freelancerEmail || 'Growlanzo verified freelancer')}</small></div>
      <div><h4>Invoice details</h4><p>${esc(longDate(m.issuedAt))}</p><small>Contract ${esc(m.contractId ? m.contractId.slice(0, 8).toUpperCase() : '—')}</small><small>Method ${esc(m.paymentMethod)}</small></div>
    </div>
    <table><thead><tr><th>Description</th><th class="num">Amount</th></tr></thead>
      <tbody><tr><td><strong>${esc(m.projectTitle)}</strong><br /><span style="font-size:11.5px;color:#64748b">Escrow release · fixed project budget · ${esc(m.currency)}</span></td><td class="num">${esc(fmt(m.contractAmount, m.currency))}</td></tr></tbody>
    </table>
    <div class="totals">
      ${row('Contract amount', fmt(m.contractAmount, m.currency))}
      ${row(`Platform fee (${m.feeRate || 5}%) — withheld from payout`, `- ${fmt(m.fee, m.currency)}`, 'fee')}
      ${row('Freelancer net payout', fmt(m.freelancerNet, m.currency))}
      ${row('Total billed to client', fmt(m.total, m.currency), 'total')}
    </div>
    <p class="note">The client pays exactly the agreed amount. The 5% commission is not added at checkout.</p>
    <div class="pay"><span>PAYMENT RECORD</span><b>${esc(paid ? 'Paid in full' : m.status)} · ${esc(m.paymentMethod)}</b><span>Settled ${esc(longDate(m.paidAt || m.issuedAt))} · Reference ${esc(m.invoiceNumber)} · Downloaded ${esc(timestamp(new Date()))}</span></div>
    <div class="gw"><span>PAYMENT GATEWAY (TRANSPARENCY)</span><p>${/razorpay/i.test(m.paymentMethod) ? 'Processed by Razorpay. Razorpay charges a standard domestic fee of 2% + 18% GST on the transaction amount (about 2.36%).' : `Processed by ${esc(m.paymentMethod)}. Payment gateway fees are absorbed by Growlanzo.`} Growlanzo absorbs this gateway cost: it is not added to the total billed to the client and not deducted from the freelancer payout.</p></div>
  </div>
  <div class="foot"><span><strong>Growlanzo</strong> · ${esc(BRAND.site)} · ${esc(BRAND.support)}</span><span>Computer-generated invoice · Amounts in ${esc(m.currency)}</span></div>
</div></body></html>`
}
