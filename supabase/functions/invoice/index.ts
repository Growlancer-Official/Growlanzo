// Invoice Edge Function
//
//   GET /functions/v1/invoice?id=<invoice_id>              → application/pdf (download)
//   GET /functions/v1/invoice?id=<invoice_id>&format=pdf   → application/pdf (download)
//   GET /functions/v1/invoice?id=<invoice_id>&format=html  → print-friendly HTML preview
//   GET /functions/v1/invoice?id=<invoice_id>&format=json  → JSON payload
//
// Access is enforced by RLS on `invoices` (participants + admins only); a
// non-participant gets 404 because the row is not visible to their JWT.
//
// Money is never trusted from the request: every amount is read from the
// invoice row and the commission is cross-checked against `platform_revenue`,
// so the document always shows the split the ledger recorded.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getCorsHeaders } from '../_shared/cors.ts'
import {
  buildModel,
  renderInvoiceHtml,
  renderInvoicePdf,
  type InvoiceRow,
} from '../_shared/invoiceDocument.ts'

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  const corsHeaders = getCorsHeaders(origin)

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const url = new URL(req.url)
    const invoiceId = url.searchParams.get('id')
    if (!invoiceId) {
      return new Response(JSON.stringify({ error: 'Missing invoice id' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } },
    )

    const { data: { user }, error: userError } = await supabaseClient.auth.getUser()
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // RLS on invoices allows participants + admins only.
    const { data: invoice, error: invoiceError } = await supabaseClient
      .from('invoices')
      .select('*')
      .eq('id', invoiceId)
      .maybeSingle()

    if (invoiceError || !invoice) {
      return new Response(JSON.stringify({ error: 'Invoice not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const row = invoice as InvoiceRow

    const [clientRes, freelancerRes, clientPrivRes, freelancerPrivRes, clientProfileRes, revenueRes] = await Promise.all([
      supabaseClient.from('profiles').select('name').eq('id', row.client_id).maybeSingle(),
      supabaseClient.from('profiles').select('name').eq('id', row.freelancer_id).maybeSingle(),
      supabaseClient.from('profiles_private').select('email').eq('id', row.client_id).maybeSingle(),
      supabaseClient.from('profiles_private').select('email').eq('id', row.freelancer_id).maybeSingle(),
      supabaseClient.from('client_profiles').select('company_name, gst_number, account_type').eq('user_id', row.client_id).maybeSingle(),
      supabaseClient.from('platform_revenue').select('gross_amount, platform_fee, freelancer_amount, status').eq('contract_id', row.contract_id).maybeSingle(),
    ])

    const client = {
      ...(clientRes.data || {}),
      email: clientPrivRes.data?.email || '',
      company_name: clientProfileRes.data?.company_name || '',
      gst_number: clientProfileRes.data?.gst_number || '',
    }
    const freelancer = { ...(freelancerRes.data || {}), email: freelancerPrivRes.data?.email || '' }
    const model = buildModel(row, client as InvoiceRow, freelancer as InvoiceRow, (revenueRes.data as InvoiceRow) || null)

    const format = (url.searchParams.get('format') || 'pdf').toLowerCase()

    if (format === 'json') {
      return new Response(JSON.stringify({ invoice: row, client, freelancer, model }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
      })
    }

    if (format === 'html') {
      return new Response(renderInvoiceHtml(model), {
        headers: { ...corsHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store' },
      })
    }

    const pdf = await renderInvoicePdf(model)
    const safeNumber = model.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '-')
    return new Response(pdf, {
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Growlanzo-Invoice-${safeNumber}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    console.error('Invoice function error:', error)
    return new Response(JSON.stringify({ error: 'Failed to load invoice' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
