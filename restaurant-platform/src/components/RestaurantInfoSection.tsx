import { Clock, MapPin, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  DayOfWeekKey,
  Restaurant,
  RestaurantWorkingDay,
} from '../../../shared-backend/types.ts';
import {
  DAY_LABELS_AR,
  ORDERED_DAYS,
  createDefaultWorkingHours,
  formatTimeAr,
} from '../../../shared-backend/workingHours.ts';
import { ImageUploader } from '../ImageUploader.tsx';
import { apiRequest } from '../lib/api.ts';

interface Props {
  restaurant: Restaurant;
  onUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

export function RestaurantInfoSection({ restaurant, onUpdated, onToast }: Props) {
  const [saving, setSaving] = useState(false);
  const [galleryInput, setGalleryInput] = useState('');
  const [form, setForm] = useState({
    name: restaurant.name || '',
    address: restaurant.address || restaurant.branches?.[0]?.address || '',
    city: restaurant.city || restaurant.branches?.[0]?.city || '',
    district: restaurant.district || restaurant.branches?.[0]?.area || '',
    additionalInfo: restaurant.additionalInfo || '',
    logoUrl: restaurant.logoUrl || '',
    coverUrl: restaurant.coverUrl || '',
    galleryUrls: Array.isArray(restaurant.galleryUrls) ? [...restaurant.galleryUrls] : [],
  });
  const [workingHours, setWorkingHours] = useState<RestaurantWorkingDay[]>(() => {
    if (Array.isArray(restaurant.workingHours) && restaurant.workingHours.length > 0) {
      const map = new Map(restaurant.workingHours.map((d) => [d.day, d]));
      return ORDERED_DAYS.map((day) => map.get(day) || { day, isDayOff: true, periods: [] });
    }
    return createDefaultWorkingHours();
  });

  useEffect(() => {
    setForm({
      name: restaurant.name || '',
      address: restaurant.address || restaurant.branches?.[0]?.address || '',
      city: restaurant.city || restaurant.branches?.[0]?.city || '',
      district: restaurant.district || restaurant.branches?.[0]?.area || '',
      additionalInfo: restaurant.additionalInfo || '',
      logoUrl: restaurant.logoUrl || '',
      coverUrl: restaurant.coverUrl || '',
      galleryUrls: Array.isArray(restaurant.galleryUrls) ? [...restaurant.galleryUrls] : [],
    });
    if (Array.isArray(restaurant.workingHours) && restaurant.workingHours.length > 0) {
      const map = new Map(restaurant.workingHours.map((d) => [d.day, d]));
      setWorkingHours(ORDERED_DAYS.map((day) => map.get(day) || { day, isDayOff: true, periods: [] }));
    }
  }, [restaurant]);

  const updateDay = (day: DayOfWeekKey, updater: (prev: RestaurantWorkingDay) => RestaurantWorkingDay) => {
    setWorkingHours((prev) => prev.map((d) => (d.day === day ? updater(d) : d)));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        address: form.address.trim(),
        city: form.city.trim(),
        district: form.district.trim(),
        additionalInfo: form.additionalInfo.trim(),
        logoUrl: form.logoUrl,
        coverUrl: form.coverUrl,
        galleryUrls: form.galleryUrls,
        workingHours,
      };

      await apiRequest('restaurant', '/api/restaurant/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await onUpdated();
      onToast('تم حفظ معلومات المطعم وساعات العمل ومزامنتها فورًا مع تطبيق العملاء.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حفظ معلومات المطعم.');
    } finally {
      setSaving(false);
    }
  };

  const openStatus = restaurant.openStatus;
  const isSuspended = restaurant.status !== 'active';

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-5xl">
      {/* Live Status Banner */}
      <div className="bg-white rounded-2xl border border-[#E4E2DC] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl">معلومات المطعم وساعات العمل</h2>
          <p className="text-xs text-[#5B5E63] mt-1">
            أي تعديل هنا يُحفظ في قاعدة البيانات المشتركة وينعكس تلقائيًا وفوريًا في تطبيق العملاء بتوقيت القاهرة (Africa/Cairo).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {openStatus && (
            <span
              className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                openStatus.isOpen ? 'bg-[#EDF7F5] text-[#0F766E]' : 'bg-[#FEF2F2] text-[#B91C1C]'
              }`}
            >
              {openStatus.labelAr}
              {openStatus.currentCairoTime ? ` · ${formatTimeAr(openStatus.currentCairoTime)} (القاهرة)` : ''}
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="h-10 px-5 rounded-xl bg-[#B85A14] hover:bg-[#111315] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ جميع التعديلات'}</span>
          </button>
        </div>
      </div>

      {isSuspended && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">
          تنبيه: حالة المطعم الإدارية حاليًا غير نشطة ({restaurant.status}). لا يمكن تجاوز قرار الإدارة الرئيسية عبر ساعات العمل أو زر الفتح.
        </div>
      )}

      {/* Read-Only Admin Fields Notice */}
      <div className="bg-[#FAFAF8] rounded-2xl border border-[#E4E2DC] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <strong className="text-[#5B5E63]">التصنيفات المعتمدة: </strong>
            <span className="font-bold text-[#111315]">
              {restaurant.categoryNamesAr && restaurant.categoryNamesAr.length > 0
                ? restaurant.categoryNamesAr.join('، ')
                : restaurant.category || 'غير محدد'}
            </span>
          </span>
          <span>
            <strong className="text-[#5B5E63]">نسبة العمولة: </strong>
            <span className="font-bold text-[#111315] tabular-nums">{restaurant.commissionRate}٪</span>
          </span>
        </div>
        <span className="text-[#5B5E63]">هذه الحقول تُدار حصريًا من لوحة الإدارة الرئيسية (Super Admin)</span>
      </div>

      {/* Basic Info */}
      <section className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
        <h3 className="font-display font-bold text-lg">البيانات الأساسية</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#3C3F44] mb-1">اسم المطعم *</label>
            <input
              required
              minLength={2}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#3C3F44] mb-1">معلومات إضافية للعملاء</label>
            <textarea
              rows={2}
              placeholder="مثال: جميع اللحوم بلدي طازجة يوميًا — خدمة التغليف الحراري متوفرة."
              value={form.additionalInfo}
              onChange={(e) => setForm({ ...form, additionalInfo: e.target.value })}
              className="w-full rounded-xl border border-[#DBD8D0] p-3 text-sm"
            />
          </div>
        </div>
      </section>

      {/* Location */}
      <section className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
        <h3 className="font-display font-bold text-lg flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#B85A14]" />
          <span>العنوان والموقع</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#3C3F44] mb-1">المدينة / المحافظة</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#3C3F44] mb-1">المنطقة / الحي</label>
            <input
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#3C3F44] mb-1">العنوان التفصيلي</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full h-10 rounded-xl border border-[#DBD8D0] px-3 text-sm"
            />
          </div>
        </div>
      </section>

      {/* Branding & Photos */}
      <section className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-5">
        <h3 className="font-display font-bold text-lg">الشعار والغلاف ومعرض صور المطعم</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <ImageUploader
            label="شعار المطعم (Logo)"
            value={form.logoUrl}
            onChange={(url) => setForm((f) => ({ ...f, logoUrl: url }))}
          />
          <ImageUploader
            label="صورة الغلاف (Cover)"
            value={form.coverUrl}
            onChange={(url) => setForm((f) => ({ ...f, coverUrl: url }))}
          />
        </div>
        <div className="space-y-3 pt-2 border-t border-[#F0EFEA]">
          <div className="text-xs font-bold text-[#3C3F44]">صور إضافية للمطعم ({form.galleryUrls.length}/16)</div>
          <ImageUploader
            label="رفع صورة جديدة للمعرض"
            value={galleryInput}
            onChange={(url) => {
              if (!url) return;
              setForm((f) => ({
                ...f,
                galleryUrls: f.galleryUrls.includes(url) ? f.galleryUrls : [...f.galleryUrls, url].slice(0, 16),
              }));
              setGalleryInput('');
            }}
          />
          {form.galleryUrls.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {form.galleryUrls.map((url, idx) => (
                <div key={`${url}_${idx}`} className="relative group rounded-xl overflow-hidden border border-[#E4E2DC] aspect-video bg-[#F6F6F3]">
                  <img src={url} alt={`صورة ${idx + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, galleryUrls: f.galleryUrls.filter((_, i) => i !== idx) }))}
                    className="absolute top-1.5 left-1.5 p-1.5 rounded-lg bg-[#111315]/80 text-white hover:bg-[#B91C1C] cursor-pointer"
                    aria-label="حذف الصورة"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Working Hours Section (Africa/Cairo) */}
      <section className="bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-lg flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#B85A14]" />
              <span>ساعات العمل الأسبوعية (توقيت القاهرة: Africa/Cairo)</span>
            </h3>
            <p className="text-xs text-[#5B5E63] mt-1">
              يمكنك إضافة أكثر من فترة عمل في اليوم الواحد، ودعم الفترات الممتدة بعد منتصف الليل (مثال: 18:00 إلى 02:00).
            </p>
          </div>
          {openStatus?.nextOpeningLabel && !openStatus.isOpen && (
            <span className="text-xs font-semibold text-[#B85A14] bg-[#FFF7ED] border border-[#FED7AA] px-3 py-1.5 rounded-lg">
              موعد الفتح القادم: {openStatus.nextOpeningLabel}
            </span>
          )}
        </div>

        <div className="divide-y divide-[#F0EFEA] border border-[#E4E2DC] rounded-xl overflow-hidden">
          {workingHours.map((dayItem) => (
            <div key={dayItem.day} className="p-4 flex flex-col gap-3 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="font-bold text-sm w-20">{DAY_LABELS_AR[dayItem.day]}</span>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dayItem.isDayOff}
                      onChange={(e) => {
                        const off = e.target.checked;
                        updateDay(dayItem.day, (prev) => ({
                          ...prev,
                          isDayOff: off,
                          periods: off ? [] : prev.periods.length > 0 ? prev.periods : [{ open: '10:00', close: '23:59' }],
                        }));
                      }}
                    />
                    <span className={dayItem.isDayOff ? 'text-[#B91C1C]' : 'text-[#5B5E63]'}>
                      {dayItem.isDayOff ? 'يوم إجازة (مغلق)' : 'يوم عمل'}
                    </span>
                  </label>
                </div>
                {!dayItem.isDayOff && dayItem.periods.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      updateDay(dayItem.day, (prev) => ({
                        ...prev,
                        periods: [...prev.periods, { open: '18:00', close: '23:00' }],
                      }))
                    }
                    className="h-8 px-3 rounded-lg border border-[#DBD8D0] text-xs font-bold hover:border-[#B85A14] hover:text-[#B85A14] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة فترة</span>
                  </button>
                )}
              </div>

              {!dayItem.isDayOff && (
                <div className="space-y-2 sm:pr-24">
                  {dayItem.periods.map((period, idx) => {
                    const crossesMidnight = period.close < period.open;
                    return (
                      <div key={idx} className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-[#5B5E63] w-14">فترة {idx + 1}:</span>
                        <label className="text-xs text-[#5B5E63]">من</label>
                        <input
                          type="time"
                          value={period.open}
                          onChange={(e) =>
                            updateDay(dayItem.day, (prev) => ({
                              ...prev,
                              periods: prev.periods.map((p, i) => (i === idx ? { ...p, open: e.target.value } : p)),
                            }))
                          }
                          className="h-9 rounded-lg border border-[#DBD8D0] px-2.5 text-xs tabular-nums"
                        />
                        <label className="text-xs text-[#5B5E63]">إلى</label>
                        <input
                          type="time"
                          value={period.close}
                          onChange={(e) =>
                            updateDay(dayItem.day, (prev) => ({
                              ...prev,
                              periods: prev.periods.map((p, i) => (i === idx ? { ...p, close: e.target.value } : p)),
                            }))
                          }
                          className="h-9 rounded-lg border border-[#DBD8D0] px-2.5 text-xs tabular-nums"
                        />
                        {crossesMidnight && (
                          <span className="text-[11px] font-semibold text-[#0F766E] bg-[#EDF7F5] px-2 py-0.5 rounded-md">
                            يمتد لبعد منتصف الليل
                          </span>
                        )}
                        {dayItem.periods.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDay(dayItem.day, (prev) => ({
                                ...prev,
                                periods: prev.periods.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1.5 rounded-lg border border-[#E4E2DC] text-[#B91C1C] cursor-pointer"
                            aria-label="حذف الفترة"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="h-11 px-6 rounded-xl bg-[#111315] hover:bg-[#B85A14] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'جارٍ الحفظ...' : 'حفظ معلومات المطعم وساعات العمل'}</span>
          </button>
        </div>
      </section>
    </form>
  );
}
