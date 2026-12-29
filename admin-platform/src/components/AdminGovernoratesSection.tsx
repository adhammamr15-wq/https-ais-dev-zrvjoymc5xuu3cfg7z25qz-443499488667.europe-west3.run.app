import { MapPin, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { Governorate, Restaurant } from '../../../shared-backend/types.ts';
import { apiRequest } from '../lib/api.ts';

export function AdminGovernoratesSection({
  governorates,
  restaurants,
  onUpdated,
  onToast,
}: {
  governorates: Governorate[];
  restaurants: Restaurant[];
  onUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
}) {
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNameAr, setEditNameAr] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editActive, setEditActive] = useState(true);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) return;
    setSaving(true);
    try {
      await apiRequest('admin', '/api/admin/governorates', {
        method: 'POST',
        body: JSON.stringify({
          nameAr: nameAr.trim(),
          nameEn: nameEn.trim() || undefined,
          isActive: true,
        }),
      });
      setNameAr('');
      setNameEn('');
      onToast('تمت إضافة المحافظة بنجاح.');
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إضافة المحافظة.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editNameAr.trim()) return;
    setSaving(true);
    try {
      await apiRequest('admin', `/api/admin/governorates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nameAr: editNameAr.trim(),
          nameEn: editNameEn.trim() || undefined,
          isActive: editActive,
        }),
      });
      setEditingId(null);
      onToast('تم تحديث بيانات المحافظة.');
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث المحافظة.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (gov: Governorate) => {
    try {
      await apiRequest('admin', `/api/admin/governorates/${gov.id}`, {
        method: 'DELETE',
      });
      onToast(`تم حذف محافظة «${gov.nameAr}».`);
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'لا يمكن حذف محافظة مرتبطة بمطاعم.');
    }
  };

  const unassignedRestaurants = restaurants.filter(
    (r) => !r.governorateId || !governorates.some((g) => g.id === r.governorateId)
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleCreate}
          className="lg:col-span-4 bg-white rounded-2xl border border-[#E2E4E9] p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#B85A14]" />
            <h2 className="font-display font-bold text-lg text-[#111315]">إضافة محافظة جديدة</h2>
          </div>
          <p className="text-xs text-[#5B5E63]">
            تُستخدم المحافظات لتنظيم المطاعم وتسهيل تصفية العملاء للمطاعم القريبة منهم.
          </p>
          <div>
            <label className="block text-xs font-semibold text-[#5B5E63] mb-1">اسم المحافظة (عربي) *</label>
            <input
              required
              placeholder="مثال: القاهرة"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5B5E63] mb-1">الاسم بالإنجليزية (اختياري)</label>
            <input
              dir="ltr"
              placeholder="Cairo"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#D4D7DD] px-3 text-sm text-right"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-11 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'جارٍ الإضافة...' : 'إضافة المحافظة'}</span>
          </button>
        </form>

        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white rounded-2xl border border-[#E2E4E9] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E4E9]">
              <h2 className="font-display font-bold text-base text-[#111315]">
                المحافظات المسجلة ({governorates.length})
              </h2>
            </div>
            <div className="divide-y divide-[#F0F1F4]">
              {governorates.map((gov) => {
                const linked = restaurants.filter(
                  (r) => r.governorateId === gov.id || (!r.governorateId && r.city === gov.nameAr)
                );
                const isEditing = editingId === gov.id;
                return (
                  <div key={gov.id} className="p-4 space-y-2.5">
                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          value={editNameAr}
                          onChange={(e) => setEditNameAr(e.target.value)}
                          className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-sm flex-1 min-w-[140px]"
                        />
                        <input
                          dir="ltr"
                          value={editNameEn}
                          onChange={(e) => setEditNameEn(e.target.value)}
                          placeholder="English"
                          className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-sm w-36 text-right"
                        />
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={editActive}
                            onChange={(e) => setEditActive(e.target.checked)}
                          />
                          <span>نشطة</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(gov.id)}
                          disabled={saving}
                          className="h-9 px-3 rounded-lg bg-[#0F766E] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>حفظ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="h-9 px-2.5 rounded-lg border border-[#D4D7DD] text-xs cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-display font-bold text-sm text-[#111315]">{gov.nameAr}</span>
                          {gov.nameEn && <span className="text-xs text-[#5B5E63]">({gov.nameEn})</span>}
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              gov.isActive !== false
                                ? 'bg-[#EDF7F5] text-[#0F766E]'
                                : 'bg-[#FEF2F2] text-[#B91C1C]'
                            }`}
                          >
                            {gov.isActive !== false ? 'نشطة' : 'موقوفة'}
                          </span>
                          <span className="text-xs text-[#5B5E63] tabular-nums">
                            {linked.length} مطعم
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(gov.id);
                              setEditNameAr(gov.nameAr);
                              setEditNameEn(gov.nameEn || '');
                              setEditActive(gov.isActive !== false);
                            }}
                            className="p-1.5 rounded-lg border border-[#D4D7DD] text-[#111315] hover:bg-[#F8F9FB] cursor-pointer"
                            title="تعديل"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={linked.length > 0}
                            onClick={() => handleDelete(gov)}
                            className="p-1.5 rounded-lg border border-[#D4D7DD] text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                            title={linked.length > 0 ? 'لا يمكن الحذف لوجود مطاعم مرتبطة' : 'حذف المحافظة'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                    {linked.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {linked.map((r) => (
                          <span
                            key={r.id}
                            className="px-2.5 py-0.5 rounded-md bg-[#F4F5F7] text-[#3C3F44] text-[11px] font-semibold"
                          >
                            {r.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {unassignedRestaurants.length > 0 && (
                <div className="p-4 bg-[#FFFBEB] space-y-1.5">
                  <div className="text-xs font-bold text-[#92400E]">
                    مطاعم غير مرتبطة بمحافظة محددة ({unassignedRestaurants.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {unassignedRestaurants.map((r) => (
                      <span key={r.id} className="px-2.5 py-0.5 rounded-md bg-white border border-[#FDE68A] text-[11px] font-semibold">
                        {r.name} ({r.city || 'غير محدد'})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
