import crypto from 'crypto';
import type { PaymentConfiguration, PaymentMethod } from './types.ts';

export const ELECTRONIC_UNAVAILABLE_MESSAGE = 'الدفع الإلكتروني سيكون متاحًا قريبًا.';

export function getAvailableCheckoutPaymentMethods(config: PaymentConfiguration): Array<{
  id: PaymentMethod;
  label: string;
  description: string;
  available: boolean;
  statusTag?: string;
  unavailableMessage?: string;
}> {
  const isElectronicActive =
    config.electronicEnabled && config.mode === 'active';

  const statusTag = isElectronicActive
    ? 'متاح'
    : config.mode === 'maintenance'
    ? 'صيانة مؤقتة'
    : config.mode === 'failure'
    ? 'متوقف مؤقتًا'
    : 'قريبًا';

  return [
    {
      id: 'cash_on_delivery',
      label: 'الدفع عند الاستلام',
      description: 'ادفع نقدًا عند وصول الطلب عبر مندوب المطعم',
      available: true,
    },
    {
      id: 'pay_at_pickup',
      label: 'الدفع عند استلام الطلب من المطعم',
      description: 'استلم طلبك من الفرع وادفع مباشرة عند الكاشير',
      available: true,
    },
    {
      id: 'electronic_coming_soon',
      label: isElectronicActive ? 'الدفع الإلكتروني' : 'الدفع الإلكتروني — قريبًا',
      description: isElectronicActive
        ? 'بطاقات فيزا وماستركارد والمحافظ الإلكترونية وفوري'
        : 'سيتم تفعيل Paymob وفوري وفيزا وماستركارد والمحافظ الإلكترونية قريبًا',
      available: isElectronicActive,
      statusTag,
      unavailableMessage: isElectronicActive ? undefined : ELECTRONIC_UNAVAILABLE_MESSAGE,
    },
  ];
}

export function assertPaymentMethodAllowed(
  method: PaymentMethod,
  config: PaymentConfiguration
): { ok: true } | { ok: false; message: string } {
  if (method === 'cash_on_delivery' || method === 'pay_at_pickup') {
    return { ok: true };
  }
  if (!config.electronicEnabled || config.mode !== 'active') {
    return {
      ok: false,
      message: config.unavailableMessage || ELECTRONIC_UNAVAILABLE_MESSAGE,
    };
  }
  return { ok: true };
}

/**
 * Verifies future payment provider webhook HMAC signature.
 * Secret MUST come from server environment variable (never hardcoded).
 */
export function verifyPaymentWebhookSignature(
  rawBody: string,
  providedSignature: string,
  secretEnvKey = 'PAYMENT_WEBHOOK_SECRET'
): boolean {
  const secret = process.env[secretEnvKey];
  if (!secret || !providedSignature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedSignature, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
