import { jsPDF } from 'jspdf';

export interface WalletReceiptPayload {
  receiptNumber: string;
  restaurantName: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  createdAt: string;
  paymentReference?: string;
  note?: string;
  statusLabel?: string;
  createdByName?: string;
  restaurantPhone?: string;
}

function formatMoneyAr(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م`;
}

function formatDateAr(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      timeZone: 'Africa/Cairo',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderReceiptCanvas(data: WalletReceiptPayload): HTMLCanvasElement {
  const width = 1240;
  const height = 1754; // A4 @ 150dpi approx
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر إنشاء لوحة رسم الإيصال.');
  }

  ctx.direction = 'rtl';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const fontStack = "'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Arial, sans-serif";

  // Top Header Band
  ctx.fillStyle = '#0F141A';
  ctx.fillRect(0, 0, width, 240);

  // Terracotta accent line
  ctx.fillStyle = '#B85A14';
  ctx.fillRect(0, 240, width, 14);

  // Brand title
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'right';
  ctx.font = `800 50px ${fontStack}`;
  ctx.fillText('مطاعم مصر  |  MAT3AM MASR', width - 80, 108);

  ctx.fillStyle = '#FDBA74';
  ctx.font = `700 30px ${fontStack}`;
  ctx.fillText('إيصال شحن رصيد محفظة المطعم', width - 80, 168);

  // Official status pill on left side of header
  drawRoundedRect(ctx, 80, 76, 260, 76, 18);
  ctx.fillStyle = '#0F766E';
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 28px ${fontStack}`;
  ctx.fillText(data.statusLabel || 'معتمد ومؤكد', 210, 124);

  // Receipt Reference Card
  drawRoundedRect(ctx, 80, 300, width - 160, 140, 22);
  ctx.fillStyle = '#FAFAF8';
  ctx.fill();
  ctx.strokeStyle = '#E4E2DC';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#5B5E63';
  ctx.font = `600 24px ${fontStack}`;
  ctx.fillText('رقم الإيصال المرجعي', width - 120, 350);
  ctx.fillStyle = '#111315';
  ctx.font = `800 34px monospace`;
  ctx.fillText(data.receiptNumber, width - 120, 402);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#5B5E63';
  ctx.font = `600 24px ${fontStack}`;
  ctx.fillText('تاريخ ووقت الإصدار (بتوقيت القاهرة)', 120, 350);
  ctx.fillStyle = '#111315';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText(formatDateAr(data.createdAt), 120, 402);

  // Amount Highlight Box
  drawRoundedRect(ctx, 80, 480, width - 160, 190, 26);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#6EE7B7';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#065F46';
  ctx.font = `700 28px ${fontStack}`;
  ctx.fillText('المبلغ المستلم والمُضاف للمحفظة', width / 2, 542);
  ctx.fillStyle = '#0F766E';
  ctx.font = `800 68px ${fontStack}`;
  ctx.fillText(formatMoneyAr(data.amount), width / 2, 626);

  // Details Table
  const rows: Array<{ label: string; value: string; accent?: string }> = [
    { label: 'اسم المطعم', value: data.restaurantName },
    { label: 'الرصيد قبل الشحن', value: formatMoneyAr(data.balanceBefore) },
    { label: 'المبلغ المضاف', value: `+ ${formatMoneyAr(data.amount)}`, accent: '#0F766E' },
    { label: 'الرصيد بعد الشحن', value: formatMoneyAr(data.balanceAfter), accent: '#111315' },
    { label: 'الرقم المرجعي للتحويل', value: data.paymentReference || 'غير محدد' },
    { label: 'حالة العملية', value: data.statusLabel || 'معتمد ومضاف إلى المحفظة', accent: '#0F766E' },
    { label: 'تم الاعتماد بواسطة', value: data.createdByName || 'إدارة منصة مطاعم مصر' },
  ];

  let y = 720;
  const rowH = 88;
  drawRoundedRect(ctx, 80, y, width - 160, rowH * rows.length, 22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E4E2DC';
  ctx.lineWidth = 2;
  ctx.stroke();

  rows.forEach((row, idx) => {
    const rowY = y + idx * rowH;
    if (idx % 2 === 1) {
      ctx.fillStyle = '#FAFAF8';
      ctx.fillRect(82, rowY + 2, width - 164, rowH - 4);
    }
    if (idx > 0) {
      ctx.strokeStyle = '#EAE8E2';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(80, rowY);
      ctx.lineTo(width - 80, rowY);
      ctx.stroke();
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#5B5E63';
    ctx.font = `700 26px ${fontStack}`;
    ctx.fillText(row.label, width - 120, rowY + 54);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.accent || '#111315';
    ctx.font = `800 28px ${fontStack}`;
    ctx.fillText(row.value, 120, rowY + 54);
  });

  y += rowH * rows.length + 45;

  // Note Box (if exists)
  if (data.note && data.note.trim()) {
    drawRoundedRect(ctx, 80, y, width - 160, 140, 20);
    ctx.fillStyle = '#FFF7ED';
    ctx.fill();
    ctx.strokeStyle = '#FED7AA';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#9A3412';
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText('ملاحظات العملية:', width - 120, y + 48);

    ctx.fillStyle = '#111315';
    ctx.font = `600 24px ${fontStack}`;
    const trimmed = data.note.trim().slice(0, 120);
    ctx.fillText(trimmed, width - 120, y + 96);
    y += 180;
  }

  // Verification Box
  ctx.strokeStyle = '#D4D7DD';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, height - 180);
  ctx.lineTo(width - 80, height - 180);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#111315';
  ctx.font = `700 24px ${fontStack}`;
  ctx.fillText(
    'هذا إيصال إلكتروني معتمد صادر عن منصة مطاعم مصر (MAT3AM MASR).',
    width / 2,
    height - 120
  );
  ctx.fillStyle = '#6B7280';
  ctx.font = `600 20px ${fontStack}`;
  ctx.fillText(
    'يُستخدم هذا الإيصال لإثبات إضافة الرصيد إلى محفظة المطعم لخصم عمولة المنصة (5٪) عند قبول الطلبات فقط.',
    width / 2,
    height - 76
  );

  return canvas;
}

export async function generateReceiptPdfBlob(data: WalletReceiptPayload): Promise<{ blob: Blob; fileName: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }
  const canvas = renderReceiptCanvas(data);
  const imgData = canvas.toDataURL('image/png', 1.0);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  const safeNum = (data.receiptNumber || 'receipt').replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `MAT3AM_MASR_Receipt_${safeNum}.pdf`;
  const blob = doc.output('blob');
  return { blob, fileName };
}

export async function downloadReceiptPdf(data: WalletReceiptPayload): Promise<string> {
  const { blob, fileName } = await generateReceiptPdfBlob(data);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return fileName;
}

export function buildWhatsAppReceiptMessage(data: WalletReceiptPayload): string {
  return [
    '🧾 *إيصال شحن رصيد محفظة المطعم — مطاعم مصر (MAT3AM MASR)*',
    `رقم الإيصال: ${data.receiptNumber}`,
    `المطعم: ${data.restaurantName}`,
    `المبلغ المستلم: ${formatMoneyAr(data.amount)}`,
    `الرصيد قبل الشحن: ${formatMoneyAr(data.balanceBefore)}`,
    `الرصيد بعد الشحن: ${formatMoneyAr(data.balanceAfter)}`,
    `التاريخ والوقت: ${formatDateAr(data.createdAt)}`,
    data.paymentReference ? `المرجع: ${data.paymentReference}` : null,
    `الحالة: ${data.statusLabel || 'معتمد ومؤكد'}`,
    data.note ? `ملاحظة: ${data.note}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

function normalizeWhatsAppPhone(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('01') && digits.length === 11) return `20${digits.slice(1)}`;
  return digits;
}

export async function shareReceiptViaWhatsApp(
  data: WalletReceiptPayload,
  phone?: string
): Promise<'shared_file' | 'downloaded_and_opened'> {
  const message = buildWhatsAppReceiptMessage(data);
  const { blob, fileName } = await generateReceiptPdfBlob(data);
  const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        title: `إيصال ${data.receiptNumber}`,
        text: message,
        files: [pdfFile],
      });
      return 'shared_file';
    } catch {
      // User dismissed or browser blocked; fallback to download + WhatsApp link
    }
  }

  // Fallback: Download PDF + open WhatsApp chat with text summary
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);

  const normalizedPhone = normalizeWhatsAppPhone(phone || data.restaurantPhone);
  const waBase = normalizedPhone ? `https://wa.me/${normalizedPhone}` : 'https://wa.me/';
  const waUrl = `${waBase}?text=${encodeURIComponent(message)}`;
  const link = document.createElement('a');
  link.href = waUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  return 'downloaded_and_opened';
}
