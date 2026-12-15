import QRCodeLib from 'qrcode';
import PDFDocument from 'pdfkit';
import archiver from 'archiver';
import crypto from 'crypto';
import QRCode from '../models/QRCode.js';

const PRODUCTION_CLIENT_URL = 'https://qr-handling-client.vercel.app';
const isVercelPreviewUrl = (url = '') =>
  /qr-handling-client-(?:git-|[\w-]+-ashishkhadge)/i.test(url);

export const resolvePublicBaseUrl = (req = null) => {
  const rawConfigured = (process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || '').trim();
  const firstConfigured = rawConfigured
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .find(Boolean) || '';
  const isLocalConfigured = !firstConfigured || /localhost|127\.0\.0\.1/i.test(firstConfigured);

  if (firstConfigured && !isLocalConfigured && !isVercelPreviewUrl(firstConfigured)) {
    return firstConfigured;
  }

  if (req) {
    const origin = (req.headers?.origin || '').trim().replace(/\/$/, '');
    if (origin && !/localhost|127\.0\.0\.1/i.test(origin)) {
      return isVercelPreviewUrl(origin) ? PRODUCTION_CLIENT_URL : origin;
    }

    const forwardedHost = req.headers?.['x-forwarded-host'];
    const host = (forwardedHost ? String(forwardedHost).split(',')[0].trim() : req.get?.('host')) || '';
    if (host && !/localhost|127\.0\.0\.1/i.test(host)) {
      if (/^tably-theta\.vercel\.app$/i.test(host) || isVercelPreviewUrl(host)) {
        return PRODUCTION_CLIENT_URL;
      }
      const proto = req.headers?.['x-forwarded-proto']
        ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
        : req.protocol || 'https';
      return `${proto}://${host}`;
    }
  }

  if (process.env.VERCEL || isVercelPreviewUrl(firstConfigured)) {
    return PRODUCTION_CLIENT_URL;
  }

  return firstConfigured || 'http://localhost:5173';
};

export const buildTableTargetPath = (restaurantSlug, tableId) =>
  `/restaurant/${restaurantSlug}/table/${tableId}`;

export const buildFullQrUrl = (targetPath, req = null) => {
  const baseUrl = resolvePublicBaseUrl(req);
  return `${baseUrl}${targetPath}`;
};

export const generateQrDataUrl = async (url) => {
  return QRCodeLib.toDataURL(url, {
    width: 600,
    margin: 2,
    color: {
      dark: '#722f37',
      light: '#FFFDF8',
    },
    errorCorrectionLevel: 'H',
  });
};

export const generateQrBuffer = async (url) => {
  return QRCodeLib.toBuffer(url, {
    width: 800,
    margin: 2,
    color: {
      dark: '#722f37',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'H',
  });
};

export const createOrRegenerateTableQR = async ({ restaurant, table, regenerate = false, req = null }) => {
  const targetPath = buildTableTargetPath(restaurant.slug, table._id);
  const fullUrl = buildFullQrUrl(targetPath, req);
  const qrDataUrl = await generateQrDataUrl(fullUrl);
  const token = `tf_${restaurant.slug}_t${table.tableNumber}_${crypto.randomBytes(4).toString('hex')}`;

  let qrDoc = await QRCode.findOne({ restaurantId: restaurant._id, tableId: table._id });

  if (qrDoc && !regenerate) {
    qrDoc.targetPath = targetPath;
    qrDoc.qrDataUrl = qrDataUrl;
    await qrDoc.save();
    return qrDoc;
  }

  if (qrDoc && regenerate) {
    qrDoc.codeToken = token;
    qrDoc.targetPath = targetPath;
    qrDoc.qrDataUrl = qrDataUrl;
    qrDoc.version += 1;
    qrDoc.isActive = true;
    await qrDoc.save();
    return qrDoc;
  }

  qrDoc = await QRCode.create({
    restaurantId: restaurant._id,
    branchId: table.branchId || null,
    tableId: table._id,
    tableNumber: table.tableNumber,
    codeToken: token,
    targetPath,
    qrDataUrl,
  });

  table.qrCodeId = qrDoc._id;
  await table.save();
  return qrDoc;
};

export const buildPrintableCardPDF = async ({ restaurant, table, qrDoc, req = null }) => {
  const fullUrl = buildFullQrUrl(qrDoc.targetPath, req);
  const qrPng = await generateQrBuffer(fullUrl);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 32 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Cream card background
    doc.rect(0, 0, doc.page.width, doc.page.height).fill('#e8dcc6');
    // Burgundy inner frame
    doc.lineWidth(3).strokeColor('#722f37').rect(18, 18, doc.page.width - 36, doc.page.height - 36).stroke();
    doc.lineWidth(1).strokeColor('#b7a89a').rect(24, 24, doc.page.width - 48, doc.page.height - 48).stroke();

    // Header
    doc.fillColor('#722f37').font('Helvetica-Bold').fontSize(22).text(restaurant.name.toUpperCase(), 32, 46, {
      align: 'center',
    });
    doc.fillColor('#35251E').font('Helvetica').fontSize(10).text(restaurant.tagline || 'Scan to Dine Smartly', 32, 74, {
      align: 'center',
    });

    // Table badge
    doc.roundedRect(doc.page.width / 2 - 70, 98, 140, 32, 16).fill('#722f37');
    doc.fillColor('#FFFDF8').font('Helvetica-Bold').fontSize(14).text(`TABLE ${table.tableNumber}`, 0, 108, {
      align: 'center',
    });

    // QR Code white frame
    const qrSize = 210;
    const qrX = (doc.page.width - qrSize) / 2;
    const qrY = 148;
    doc.roundedRect(qrX - 12, qrY - 12, qrSize + 24, qrSize + 24, 12).fill('#FFFFFF');
    doc.image(qrPng, qrX, qrY, { width: qrSize, height: qrSize });

    // Instructions
    doc.fillColor('#35251E').font('Helvetica-Bold').fontSize(13).text('Scan for Menu, Ordering & Service', 32, 385, {
      align: 'center',
    });
    doc.fillColor('#5C4B43').font('Helvetica').fontSize(9.5).text(
      'Point your smartphone camera at the QR code to browse dishes, customize your meal, call your waiter, or pay online.',
      44,
      407,
      { align: 'center', width: doc.page.width - 88 }
    );

    doc.fillColor('#722f37').font('Helvetica-Bold').fontSize(9).text(`Powered by TABLEFLOW • ${qrDoc.codeToken}`, 32, 470, {
      align: 'center',
    });

    doc.end();
  });
};

export const streamAllQrZip = async ({ restaurant, tablesWithQr, res, req = null }) => {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${restaurant.slug}-table-qrs.zip"`);

  const archive = archiver('zip', { zlib: { level: 9 } });
  archive.pipe(res);

  for (const { table, qrDoc } of tablesWithQr) {
    if (!qrDoc) continue;
    const fullUrl = buildFullQrUrl(qrDoc.targetPath, req);
    const pngBuffer = await generateQrBuffer(fullUrl);
    const pdfBuffer = await buildPrintableCardPDF({ restaurant, table, qrDoc, req });
    archive.append(pngBuffer, { name: `png/table-${table.tableNumber}-qr.png` });
    archive.append(pdfBuffer, { name: `printable-cards/table-${table.tableNumber}-card.pdf` });
  }

  await archive.finalize();
};
