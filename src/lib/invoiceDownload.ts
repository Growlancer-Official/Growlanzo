// ────────────────────────────────────────────────────────────────────────────
// GROWLANZO — invoice download
//
// The `invoice` edge function returns a real, server-rendered PDF
// (application/pdf, Content-Disposition: attachment) built from the invoice row
// and the platform_revenue split. This helper fetches it with the caller's JWT
// and saves it with a stable, human filename.
//
// Nothing is generated in the browser: amounts, dates and the fee split come
// from the server so a client cannot alter what the PDF says.
// ────────────────────────────────────────────────────────────────────────────
import { supabase } from './supabase';

export interface InvoiceDownloadResult {
  ok: boolean;
  filename?: string;
  /** Opened the HTML preview instead (PDF endpoint unavailable). */
  fallbackOpened?: boolean;
}

function fallbackFilename(invoiceNumber?: string): string {
  const safe = (invoiceNumber || 'invoice').replace(/[^A-Za-z0-9._-]/g, '-');
  return `Growlanzo-Invoice-${safe}.pdf`;
}

function filenameFromDisposition(header: string | null, invoiceNumber?: string): string {
  if (header) {
    const match = /filename="?([^";]+)"?/i.exec(header);
    if (match?.[1]) return match[1];
  }
  return fallbackFilename(invoiceNumber);
}

export async function downloadInvoicePdf(invoiceId: string, invoiceNumber?: string): Promise<InvoiceDownloadResult> {
  const base = import.meta.env.VITE_SUPABASE_URL;
  if (!base) return { ok: false };

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false };

  const url = `${base}/functions/v1/invoice?id=${encodeURIComponent(invoiceId)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${session.access_token}` } });

  if (!res.ok) {
    // Keep the action useful when the PDF endpoint is unavailable (e.g. an
    // older deployment): open the server-rendered preview instead.
    window.open(`${url}&format=html`, '_blank', 'noopener');
    return { ok: false, fallbackOpened: true };
  }

  const blob = await res.blob();
  const filename = filenameFromDisposition(res.headers.get('Content-Disposition'), invoiceNumber);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoke on the next tick so Safari/Firefox have started the download.
  setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);

  return { ok: true, filename };
}
