import { jsPDF } from 'jspdf';

const fmtRs = (amount) => `Rs. ${Number(amount || 0).toFixed(2)}`;

export function buildBillPdfDocument({ restaurant = null, invoice, order = null }) {
  if (!invoice) return null;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  // Top Burgundy Header Band
  doc.setFillColor(114, 47, 55); // #722f37
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setTextColor(255, 253, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(String(restaurant?.name || invoice.restaurantName || 'TABLEFLOW Restaurant'), margin, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(232, 220, 198);
  const addrParts = [restaurant?.address?.street, restaurant?.address?.city].filter(Boolean);
  if (addrParts.length) {
    doc.text(addrParts.join(', '), margin, 22);
  }
  if (restaurant?.gstNumber) {
    doc.text(`GSTIN: ${restaurant.gstNumber}`, margin, addrParts.length ? 27.5 : 22);
  }

  // Right status pill inside header
  const statusText = String(invoice.status || 'PAID').toUpperCase();
  doc.setFillColor(213, 166, 74); // #D5A64A
  doc.roundedRect(pageWidth - margin - 26, 11, 26, 8, 2, 2, 'F');
  doc.setTextColor(53, 37, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(statusText, pageWidth - margin - 13, 16.3, { align: 'center' });

  y = 44;

  // Metadata Box
  doc.setFillColor(251, 248, 242); // #fbf8f2
  doc.setDrawColor(183, 168, 154);
  doc.roundedRect(margin, y, contentWidth, 26, 3, 3, 'FD');

  const issuedStr = invoice.issuedAt
    ? new Date(invoice.issuedAt).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  const orderNumText =
    order?.orderNumber ||
    (Array.isArray(invoice.orderNumbers) ? invoice.orderNumbers.join(', ') : '') ||
    '-';

  doc.setTextColor(53, 37, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Bill #: ${invoice.invoiceNumber || ''}`, margin + 4, y + 7);
  doc.text(`Table ${invoice.tableNumber || '-'}`, pageWidth - margin - 4, y + 7, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(92, 75, 67);
  doc.text(`Order(s): ${orderNumText}`, margin + 4, y + 13.5);
  doc.text(`Date: ${issuedStr}`, pageWidth - margin - 4, y + 13.5, { align: 'right' });

  const methodLabel = String(invoice.paymentMethod || 'cash').toUpperCase();
  doc.text(`Payment Method: ${methodLabel}`, margin + 4, y + 20);
  if (invoice.collectedByName) {
    doc.text(`Collected By: ${invoice.collectedByName}`, pageWidth - margin - 4, y + 20, {
      align: 'right',
    });
  }

  y += 34;

  // Table Header
  doc.setFillColor(232, 220, 198);
  doc.rect(margin, y, contentWidth, 8.5, 'F');
  doc.setTextColor(114, 47, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('ITEM', margin + 3, y + 5.7);
  doc.text('QTY', margin + contentWidth * 0.62, y + 5.7, { align: 'right' });
  doc.text('RATE', margin + contentWidth * 0.8, y + 5.7, { align: 'right' });
  doc.text('AMOUNT', pageWidth - margin - 3, y + 5.7, { align: 'right' });

  y += 13;

  // Line Items
  const items = invoice.lineItems || [];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(53, 37, 30);

  for (const li of items) {
    if (y > 260) {
      doc.addPage();
      y = 20;
    }
    const nameLines = doc.splitTextToSize(String(li.name || ''), contentWidth * 0.52);
    doc.text(nameLines, margin + 3, y);
    doc.text(String(li.quantity || 1), margin + contentWidth * 0.62, y, { align: 'right' });
    doc.text(fmtRs(li.unitPriceINR ?? Number(li.totalINR || 0) / Math.max(1, li.quantity || 1)), margin + contentWidth * 0.8, y, {
      align: 'right',
    });
    doc.text(fmtRs(li.totalINR), pageWidth - margin - 3, y, { align: 'right' });

    const rowHeight = Math.max(7, nameLines.length * 4.8 + 2.5);
    doc.setDrawColor(232, 220, 198);
    doc.line(margin, y + rowHeight - 3.5, pageWidth - margin, y + rowHeight - 3.5);
    y += rowHeight;
  }

  y += 4;
  if (y > 235) {
    doc.addPage();
    y = 20;
  }

  // Charges Breakdown
  const summaryRows = [
    ['Subtotal', fmtRs(invoice.subtotalINR)],
    ['CGST', fmtRs(invoice.cgstINR)],
    ['SGST', fmtRs(invoice.sgstINR)],
    ['Service Charge', fmtRs(invoice.serviceChargeINR)],
  ];
  if (Number(invoice.discountINR || 0) > 0) {
    summaryRows.push(['Discount', `- ${fmtRs(invoice.discountINR)}`]);
  }
  if (Number(invoice.tipINR || 0) > 0) {
    summaryRows.push(['Waiter Tip', fmtRs(invoice.tipINR)]);
  }

  const labelX = pageWidth - margin - 68;
  const valX = pageWidth - margin - 3;

  doc.setFontSize(9.5);
  for (const [label, val] of summaryRows) {
    const isTip = label === 'Waiter Tip';
    doc.setFont('helvetica', isTip ? 'bold' : 'normal');
    doc.setTextColor(isTip ? 114 : 92, isTip ? 47 : 75, isTip ? 55 : 67);
    doc.text(label, labelX, y);
    doc.text(val, valX, y, { align: 'right' });
    y += 6.2;
  }

  y += 2;
  doc.setFillColor(114, 47, 55);
  doc.roundedRect(labelX - 4, y - 4.5, 75, 11, 2.5, 2.5, 'F');
  doc.setTextColor(255, 253, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Grand Total', labelX, y + 2.7);
  doc.text(fmtRs(invoice.grandTotalINR), valX, y + 2.7, { align: 'right' });

  // Footer
  y += 22;
  doc.setDrawColor(183, 168, 154);
  doc.line(margin, y, pageWidth - margin, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(92, 75, 67);
  doc.text('Thank you for dining with us!  •  Powered by TABLEFLOW', pageWidth / 2, y + 7, {
    align: 'center',
  });

  return doc;
}

export function downloadBillPdf({ restaurant = null, invoice, order = null }) {
  const doc = buildBillPdfDocument({ restaurant, invoice, order });
  if (!doc) return;
  const rawName = String(invoice.invoiceNumber || `Table-${invoice.tableNumber || 'Bill'}`);
  const safeName = rawName.replace(/[^a-zA-Z0-9_-]+/g, '-');
  doc.save(`${safeName}.pdf`);
}
