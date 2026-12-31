import { COMPANY, LOGO_URL } from "@/lib/brand";
import { REPORT_CSS_VARS } from "@/lib/reportTokens";

const escapeHTML = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const money = (value) => (Number(value) || 0).toFixed(3);
const dateOnly = (value) => (value ? escapeHTML(String(value).slice(0, 10)) : "—");
const multiline = (value) => escapeHTML(value).replace(/\n/g, "<br>");

const itemRow = (item) => `
  <tr>
    <td>${escapeHTML(item.description)}</td>
    <td class="num">${escapeHTML(item.quantity)}</td>
    <td class="num">${money(item.rate)}</td>
    <td class="num">${money(item.amount)}</td>
  </tr>`;

/** Standalone A4 invoice, opened in its own tab for printing or saving as PDF. */
export function buildInvoiceHTML(invoice, client) {
  const clientLines = [client?.company, client?.address, client?.phone, client?.email]
    .filter(Boolean)
    .map((line) => `<div>${escapeHTML(line)}</div>`)
    .join("");
  const stamp = ["draft", "paid", "cancelled"].includes(invoice.status)
    ? `<div class="stamp">${escapeHTML(invoice.status)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invoice ${escapeHTML(invoice.invoice_number)}</title>
<style>
  :root { ${REPORT_CSS_VARS} }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Arial, sans-serif; color: var(--text-primary); max-width: 210mm; margin: 0 auto; padding: 24px 20px; }
  .toolbar { text-align: right; margin-bottom: 20px; }
  .toolbar button { font: inherit; font-weight: 600; min-height: 44px; padding: 0 20px; border: 0; border-radius: 6px; background: var(--brand-primary-dark); color: #fff; cursor: pointer; }
  header, .parties { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 20px; }
  header { border-bottom: 2px solid var(--brand-primary); padding-bottom: 16px; margin-bottom: 20px; }
  header img { height: 64px; }
  h1 { font-size: 26px; color: var(--brand-primary-dark); }
  h2 { font-size: 12px; color: var(--text-muted); font-weight: 600; margin-bottom: 4px; }
  .muted { color: var(--text-muted); font-size: 12px; }
  .stamp { display: inline-block; margin-top: 4px; padding: 2px 10px; border: 1px solid var(--neutral-border-strong); border-radius: 4px; text-transform: capitalize; font-weight: 600; }
  .parties { margin-bottom: 24px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 8px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--neutral-border); overflow-wrap: anywhere; }
  th { background: var(--neutral-bg); font-size: 12px; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .totals { width: 280px; max-width: 100%; margin: 16px 0 24px auto; }
  .totals tr:last-child td { font-weight: 700; font-size: 16px; border-bottom: 0; }
  section { margin-bottom: 16px; }
  tr, section, .totals { break-inside: avoid; }
  @page { size: A4 portrait; margin: 15mm; }
  @media print { body { padding: 0; max-width: none; } .toolbar { display: none; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style>
</head>
<body>
  <div class="toolbar"><button type="button" onclick="window.print()">Print / Save PDF</button></div>
  <header>
    <div>
      <img src="${escapeHTML(LOGO_URL)}" alt="${escapeHTML(COMPANY.name)}">
      <div class="muted">${escapeHTML(COMPANY.name)} · CR ${escapeHTML(COMPANY.registration)}</div>
      <div class="muted">${escapeHTML(COMPANY.phone)} · ${escapeHTML(COMPANY.email)}</div>
    </div>
    <div>
      <h1>Invoice</h1>
      <div><strong>${escapeHTML(invoice.invoice_number)}</strong></div>
      ${stamp}
    </div>
  </header>
  <div class="parties">
    <div><h2>Bill to</h2><strong>${escapeHTML(client?.name || "—")}</strong>${clientLines}</div>
    <div><h2>Issue date</h2>${dateOnly(invoice.issue_date)}</div>
    <div><h2>Due date</h2>${dateOnly(invoice.due_date)}</div>
  </div>
  <table>
    <thead><tr><th>Description</th><th class="num">Quantity</th><th class="num">Price (OMR)</th><th class="num">Amount (OMR)</th></tr></thead>
    <tbody>${(invoice.items || []).map(itemRow).join("")}</tbody>
  </table>
  <table class="totals">
    <tr><td>Subtotal</td><td class="num">${money(invoice.subtotal)} OMR</td></tr>
    <tr><td>Tax (${Number(invoice.tax_rate) || 0}%)</td><td class="num">${money(invoice.tax_amount)} OMR</td></tr>
    <tr><td>Total</td><td class="num">${money(invoice.total)} OMR</td></tr>
  </table>
  ${invoice.payment_terms ? `<section><h2>Payment terms</h2>${multiline(invoice.payment_terms)}</section>` : ""}
  ${invoice.notes ? `<section><h2>Notes</h2>${multiline(invoice.notes)}</section>` : ""}
</body>
</html>`;
}
