import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, FileText, Loader2, Receipt, Star, Wallet } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { fileUploadService, type ContractFile } from '../lib/fileUpload';
import { downloadInvoicePdf } from '../lib/invoiceDownload';
import { formatCurrency } from '../lib/currency';

type InvoiceRow = {
  id: string;
  invoice_number?: string | null;
  total?: number | null;
  freelancer_amount?: number | null;
  status?: string | null;
};

/**
 * Read-only handover card shown in the workspace once a contract is completed.
 * Files, invoice and payment stay private to the two parties; only the project's
 * public proof page (title, category, skills, budget range, date) is public.
 */
export function ContractHandover({
  contractId,
  role,
  amount,
  netAmount,
  projectId,
}: {
  contractId: string;
  role: 'client' | 'freelancer';
  amount: number;
  netAmount?: number;
  projectId?: string | null;
}) {
  const [files, setFiles] = useState<ContractFile[]>([]);
  const [invoice, setInvoice] = useState<InvoiceRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const [contractFiles, invoiceRes] = await Promise.all([
          fileUploadService.getContractFiles(contractId).catch(() => [] as ContractFile[]),
          supabase
            .from('invoices')
            .select('id, invoice_number, total, freelancer_amount, status')
            .eq('contract_id', contractId)
            .limit(1)
            .maybeSingle(),
        ]);
        if (cancelled) return;
        setFiles(contractFiles || []);
        setInvoice((invoiceRes.data as InvoiceRow | null) || null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [contractId]);

  const handleDownloadInvoice = async () => {
    if (!invoice?.id || downloading) return;
    setDownloading(true);
    try {
      await downloadInvoicePdf(invoice.id, invoice.invoice_number ?? undefined);
    } finally {
      setDownloading(false);
    }
  };

  const paidLabel = role === 'freelancer' ? (netAmount ?? amount) : amount;

  return (
    <section className="rounded-xl border border-[#C9E6CC] bg-[#EAF5EA]/50 p-4">
      <div className="flex items-start gap-2 mb-3">
        <CheckCircle2 className="w-5 h-5 text-[#14861F] shrink-0 mt-0.5" />
        <div>
          <h2 className="font-display text-lg font-bold text-[#0B0F0C]">Project completed — handover</h2>
          <p className="text-xs text-[#6A716B]">
            Files, invoice and payment details stay private between you two. The public page shows only the project
            title, category, skills, budget range and date.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#6A716B]">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading handover details…
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {/* Deliverables */}
          <div className="rounded-xl border border-[#E6E3DB] bg-white p-3">
            <h3 className="text-sm font-semibold text-[#0B0F0C] flex items-center gap-2 mb-2">
              <FileText className="w-4 h-4" /> Final files ({files.length})
            </h3>
            {files.length === 0 ? (
              <p className="text-xs text-[#6A716B]">No files were uploaded in this workspace.</p>
            ) : (
              <ul className="space-y-2">
                {files.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-[#0B0F0C] truncate">{file.file_name || 'File'}</p>
                      {file.description && <p className="text-xs text-[#6A716B] truncate">{file.description}</p>}
                    </div>
                    <a
                      href={file.public_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#14861F] hover:underline shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Payment + invoice + next steps */}
          <div className="rounded-xl border border-[#E6E3DB] bg-white p-3 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#0B0F0C] flex items-center gap-2 mb-1">
                <Wallet className="w-4 h-4" /> Payment
              </h3>
              <p className="text-sm text-[#0B0F0C]">
                {role === 'freelancer' ? 'You received ' : 'Paid through escrow '}
                <span className="font-bold">{formatCurrency(Number(paidLabel) || 0)}</span>
                {role === 'freelancer' && (
                  <span className="text-xs text-[#6A716B]"> (after the 5% platform fee)</span>
                )}
              </p>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#0B0F0C] flex items-center gap-2 mb-1">
                <Receipt className="w-4 h-4" /> Invoice
              </h3>
              {invoice ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm text-[#0B0F0C]">{invoice.invoice_number || 'Invoice ready'}</span>
                  <button
                    onClick={() => void handleDownloadInvoice()}
                    disabled={downloading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0F0C] text-white text-xs font-semibold hover:bg-[#202722] disabled:opacity-50"
                  >
                    {downloading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    {downloading ? 'Preparing…' : 'Download PDF'}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-[#6A716B]">
                  No invoice was generated for this contract yet. Paid invoices appear in Payments and Wallet.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to="/dashboard/reviews"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E3DB] text-xs font-semibold text-[#0B0F0C] hover:bg-[#F7F6F2]"
              >
                <Star className="w-3.5 h-3.5" /> Leave a review
              </Link>
              {role === 'client' ? (
                projectId ? (
                  <Link
                    to={`/client/post?from=${projectId}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#14861F] text-white text-xs font-semibold hover:bg-[#106b19]"
                  >
                    Hire again — post similar project
                  </Link>
                ) : null
              ) : (
                <Link
                  to="/dashboard/portfolio"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#14861F] text-white text-xs font-semibold hover:bg-[#106b19]"
                >
                  Add to portfolio
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
