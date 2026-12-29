import type { OrderStatus } from '../../../shared-backend/types.ts';

export function formatEgp(value: number): string {
  const formatted = new Intl.NumberFormat('ar-EG', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} ج.م`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('ar-EG').format(value);
}

export function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export function elapsedMinutes(iso: string): number {
  const diffMs = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diffMs / 60000));
}

export const STATUS_LABELS_AR: Record<OrderStatus, string> = {
  pending: 'بانتظار المراجعة',
  waiting_for_opening: 'بانتظار فتح المطعم',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  completed: 'مكتمل',
  cancelled: 'ملغي',
};

export const STATUS_TONE: Record<OrderStatus, string> = {
  pending: 'text-[#B45309]',
  waiting_for_opening: 'text-[#1E3A5F]',
  accepted: 'text-[#0F766E]',
  rejected: 'text-[#B91C1C]',
  completed: 'text-[#0F766E]',
  cancelled: 'text-[#B91C1C]',
};

export const TRACKING_STEPS: OrderStatus[] = [
  'pending',
  'accepted',
  'completed',
];

export function playOrderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.4);
    });
  } catch {
    // Ignore autoplay errors silently
  }
}

export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const bom = '\uFEFF';
  const escape = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = bom + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
