import type {
  DayOfWeekKey,
  Restaurant,
  RestaurantOpenStatus,
  RestaurantWorkingDay,
  WorkingPeriod,
} from './types.ts';

export const CAIRO_TIMEZONE = 'Africa/Cairo';

export const ORDERED_DAYS: DayOfWeekKey[] = [
  'sat',
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
];

export const DAY_LABELS_AR: Record<DayOfWeekKey, string> = {
  sat: 'السبت',
  sun: 'الأحد',
  mon: 'الاثنين',
  tue: 'الثلاثاء',
  wed: 'الأربعاء',
  thu: 'الخميس',
  fri: 'الجمعة',
};

const JS_DAY_TO_KEY: DayOfWeekKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_EN_TO_JS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function createDefaultWorkingHours(): RestaurantWorkingDay[] {
  return ORDERED_DAYS.map((day) => ({
    day,
    isDayOff: false,
    periods: [{ open: '10:00', close: '23:59' }],
  }));
}

export function isValidHHMM(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(val.trim());
  return Boolean(m);
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((x) => parseInt(x, 10));
  return h * 60 + m;
}

export function formatTimeAr(hhmm: string): string {
  if (!isValidHHMM(hhmm)) return hhmm;
  const [hRaw, mRaw] = hhmm.split(':').map((x) => parseInt(x, 10));
  const suffix = hRaw < 12 ? 'ص' : 'م';
  const h12 = hRaw % 12 === 0 ? 12 : hRaw % 12;
  const mm = String(mRaw).padStart(2, '0');
  return `${h12}:${mm} ${suffix}`;
}

export function sanitizeWorkingHours(raw: unknown): {
  ok: true;
  value: RestaurantWorkingDay[];
} | {
  ok: false;
  error: string;
} {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'جدول ساعات العمل يجب أن يكون قائمة بالأيام.' };
  }
  const byDay = new Map<DayOfWeekKey, RestaurantWorkingDay>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const dayKey = (item as { day?: unknown }).day as DayOfWeekKey;
    if (!ORDERED_DAYS.includes(dayKey)) {
      return { ok: false, error: 'يوجد يوم غير صالح في جدول ساعات العمل.' };
    }
    const isDayOff = Boolean((item as { isDayOff?: unknown }).isDayOff);
    const rawPeriods = Array.isArray((item as { periods?: unknown }).periods)
      ? ((item as { periods: unknown[] }).periods)
      : [];
    const periods: WorkingPeriod[] = [];
    if (!isDayOff) {
      if (rawPeriods.length > 6) {
        return { ok: false, error: `الحد الأقصى ٦ فترات عمل ليوم ${DAY_LABELS_AR[dayKey]}.` };
      }
      for (const p of rawPeriods) {
        const open = String((p as { open?: unknown })?.open || '').trim();
        const close = String((p as { close?: unknown })?.close || '').trim();
        if (!isValidHHMM(open) || !isValidHHMM(close)) {
          return {
            ok: false,
            error: `صيغة الوقت غير صالحة ليوم ${DAY_LABELS_AR[dayKey]}. استخدم الصيغة HH:MM (مثال 10:00).`,
          };
        }
        if (open === close) {
          return {
            ok: false,
            error: `وقت الفتح والإغلاق متطابقان ليوم ${DAY_LABELS_AR[dayKey]}.`,
          };
        }
        periods.push({ open, close });
      }
      if (periods.length === 0) {
        return {
          ok: false,
          error: `أضف فترة عمل واحدة على الأقل ليوم ${DAY_LABELS_AR[dayKey]} أو حدده كيوم إجازة.`,
        };
      }
      periods.sort((a, b) => parseTimeToMinutes(a.open) - parseTimeToMinutes(b.open));
    }
    byDay.set(dayKey, { day: dayKey, isDayOff, periods: isDayOff ? [] : periods });
  }
  const normalized = ORDERED_DAYS.map((day) => {
    const existing = byDay.get(day);
    return existing || { day, isDayOff: true, periods: [] };
  });
  return { ok: true, value: normalized };
}

export function getCairoNowParts(now: Date = new Date()): {
  jsDay: number;
  dayKey: DayOfWeekKey;
  minutesNow: number;
  hhmm: string;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TIMEZONE,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || 'Sun';
  const hourPart = parts.find((p) => p.type === 'hour')?.value || '00';
  const minutePart = parts.find((p) => p.type === 'minute')?.value || '00';
  const hour = parseInt(hourPart, 10) % 24;
  const minute = parseInt(minutePart, 10);
  const jsDay = WEEKDAY_EN_TO_JS[weekdayStr] ?? 0;
  const dayKey = JS_DAY_TO_KEY[jsDay];
  const minutesNow = hour * 60 + minute;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { jsDay, dayKey, minutesNow, hhmm };
}

function findNextOpening(
  scheduleMap: Map<DayOfWeekKey, RestaurantWorkingDay>,
  currentJsDay: number,
  minutesNow: number
): { label: string; day: DayOfWeekKey; time: string } | null {
  for (let offset = 0; offset < 8; offset++) {
    const jsDay = (currentJsDay + offset) % 7;
    const dayKey = JS_DAY_TO_KEY[jsDay];
    const dayConfig = scheduleMap.get(dayKey);
    if (!dayConfig || dayConfig.isDayOff || !dayConfig.periods.length) continue;

    const sortedPeriods = [...dayConfig.periods].sort(
      (a, b) => parseTimeToMinutes(a.open) - parseTimeToMinutes(b.open)
    );
    for (const p of sortedPeriods) {
      const openMin = parseTimeToMinutes(p.open);
      if (offset === 0 && openMin <= minutesNow) continue;
      const dayLabel =
        offset === 0
          ? 'اليوم'
          : offset === 1
            ? 'غدًا'
            : DAY_LABELS_AR[dayKey];
      return {
        label: `${dayLabel} الساعة ${formatTimeAr(p.open)}`,
        day: dayKey,
        time: p.open,
      };
    }
  }
  return null;
}

export function formatWorkingHoursSummary(schedule?: RestaurantWorkingDay[]): string {
  if (!schedule || schedule.length === 0) return 'مواعيد العمل غير محددة بعد';
  const activeDays = schedule.filter((d) => !d.isDayOff && d.periods.length > 0);
  if (activeDays.length === 0) return 'مغلق طوال الأسبوع';
  if (activeDays.length === 7) {
    const firstSig = JSON.stringify(activeDays[0].periods);
    if (activeDays.every((d) => JSON.stringify(d.periods) === firstSig)) {
      const periodsText = activeDays[0].periods
        .map((p) => `${formatTimeAr(p.open)} — ${formatTimeAr(p.close)}`)
        .join(' و ');
      return `يوميًا: ${periodsText}`;
    }
  }
  return `${activeDays.length} أيام عمل أسبوعيًا`;
}

export function computeRestaurantOpenStatus(
  restaurant: Pick<Restaurant, 'status' | 'acceptingOrders' | 'isManuallyClosed' | 'workingHours'>,
  now: Date = new Date()
): RestaurantOpenStatus {
  const cairo = getCairoNowParts(now);
  const schedule = restaurant.workingHours;
  const hasSchedule = Array.isArray(schedule) && schedule.length > 0;
  const scheduleMap = new Map<DayOfWeekKey, RestaurantWorkingDay>();
  if (hasSchedule) {
    for (const entry of schedule) {
      scheduleMap.set(entry.day, entry);
    }
  }
  const todayConfig = scheduleMap.get(cairo.dayKey);
  const todayPeriods = todayConfig && !todayConfig.isDayOff ? todayConfig.periods : [];
  const isManuallyClosed =
    typeof restaurant.isManuallyClosed === 'boolean'
      ? restaurant.isManuallyClosed
      : restaurant.acceptingOrders === false;

  // Rule 1: Super Admin suspension/deactivation overrides everything
  if (restaurant.status !== 'active') {
    return {
      isOpen: false,
      canPlaceOrder: false,
      orderMode: 'blocked',
      isManuallyClosed,
      isWithinSchedule: false,
      reason: 'suspended_by_admin',
      labelAr: 'مغلق (موقوف من الإدارة)',
      timezone: CAIRO_TIMEZONE,
      currentCairoTime: cairo.hhmm,
      currentDay: cairo.dayKey,
      todayPeriods,
    };
  }

  // Rule 2: Compute scheduled availability FIRST (schedule always takes priority over manual open!)
  let isWithinSchedule = false;
  if (!hasSchedule) {
    isWithinSchedule = true;
  } else {
    // Check yesterday's overnight spill (open > close)
    const prevJsDay = (cairo.jsDay + 6) % 7;
    const prevDayKey = JS_DAY_TO_KEY[prevJsDay];
    const prevConfig = scheduleMap.get(prevDayKey);
    if (prevConfig && !prevConfig.isDayOff) {
      for (const p of prevConfig.periods) {
        const openMin = parseTimeToMinutes(p.open);
        const closeMin = parseTimeToMinutes(p.close);
        if (closeMin < openMin && cairo.minutesNow < closeMin) {
          isWithinSchedule = true;
          break;
        }
      }
    }
    // Check today's periods (including past-midnight periods starting today)
    if (!isWithinSchedule && todayConfig && !todayConfig.isDayOff) {
      for (const p of todayConfig.periods) {
        const openMin = parseTimeToMinutes(p.open);
        const closeMin = parseTimeToMinutes(p.close);
        if (closeMin > openMin) {
          if (cairo.minutesNow >= openMin && cairo.minutesNow < closeMin) {
            isWithinSchedule = true;
            break;
          }
        } else if (closeMin < openMin && cairo.minutesNow >= openMin) {
          isWithinSchedule = true;
          break;
        }
      }
    }
  }

  // Rule 3: Outside scheduled hours -> BLOCK orders completely (even if owner pressed Open)
  if (!isWithinSchedule) {
    const nextOpening = findNextOpening(scheduleMap, cairo.jsDay, cairo.minutesNow);
    const isDayOff = Boolean(!todayConfig || todayConfig.isDayOff);
    return {
      isOpen: false,
      canPlaceOrder: false,
      orderMode: 'blocked',
      isManuallyClosed,
      isWithinSchedule: false,
      reason: isDayOff ? 'day_off' : 'outside_hours',
      labelAr: isDayOff ? 'مغلق (يوم إجازة)' : 'مغلق (خارج ساعات العمل)',
      nextOpeningLabel: nextOpening?.label,
      nextOpeningDay: nextOpening?.day,
      nextOpeningTime: nextOpening?.time,
      timezone: CAIRO_TIMEZONE,
      currentCairoTime: cairo.hhmm,
      currentDay: cairo.dayKey,
      todayPeriods,
    };
  }

  // Rule 4: Within scheduled hours, but manually closed -> customers can browse & submit orders into Waiting Orders
  if (isManuallyClosed) {
    return {
      isOpen: false,
      canPlaceOrder: true,
      orderMode: 'waiting_for_opening',
      isManuallyClosed: true,
      isWithinSchedule: true,
      reason: 'manually_closed',
      labelAr: 'مغلق مؤقتًا (يستقبل طلبات الانتظار)',
      timezone: CAIRO_TIMEZONE,
      currentCairoTime: cairo.hhmm,
      currentDay: cairo.dayKey,
      todayPeriods,
    };
  }

  // Rule 5: Active + within schedule + manually open -> Open normally
  return {
    isOpen: true,
    canPlaceOrder: true,
    orderMode: 'normal',
    isManuallyClosed: false,
    isWithinSchedule: true,
    reason: hasSchedule ? 'open' : 'open_no_schedule',
    labelAr: 'مفتوح الآن',
    timezone: CAIRO_TIMEZONE,
    currentCairoTime: cairo.hhmm,
    currentDay: cairo.dayKey,
    todayPeriods,
  };
}
