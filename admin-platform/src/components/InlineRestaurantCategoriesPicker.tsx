import { Check, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { RestaurantCategory } from '../../../shared-backend/types.ts';
import { apiRequest, getPortalToken } from '../lib/api.ts';

export interface AdminCategoryOption extends RestaurantCategory {
  restaurantCount?: number;
}

interface Props {
  categories: AdminCategoryOption[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  onCategoriesUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
  label?: string;
}

export function InlineRestaurantCategoriesPicker({
  categories,
  selectedIds,
  onChange,
  onCategoriesUpdated,
  onToast,
  label = 'تصنيفات المطعم (Restaurant Categories)',
}: Props) {
  const [showNew, setShowNew] = useState(false);
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploadingNew, setUploadingNew] = useState(false);

  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editNameAr, setEditNameAr] = useState('');
  const [editNameEn, setEditNameEn] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploadingEdit, setUploadingEdit] = useState(false);
  const newFileRef = useRef<HTMLInputElement | null>(null);
  const editFileRef = useRef<HTMLInputElement | null>(null);

  const uploadImage = async (file: File, target: 'new' | 'edit') => {
    if (target === 'new') setUploadingNew(true);
    else setUploadingEdit(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const token = getPortalToken('admin');
      const base = window.location.pathname.startsWith('/demo') ? '/demo-api' : '/api';
      const resp = await fetch(`${base}/uploads`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || 'فشل رفع الصورة.');
      const url = json.url || json.asset?.url || '';
      if (target === 'new') setNewImageUrl(url);
      else setEditImageUrl(url);
      onToast('تم رفع صورة التصنيف بنجاح.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر رفع الصورة.');
    } finally {
      if (target === 'new') setUploadingNew(false);
      else setUploadingEdit(false);
    }
  };

  const toggleCategory = (cat: AdminCategoryOption) => {
    const isSelected = selectedIds.includes(cat.id);
    if (isSelected) {
      onChange(selectedIds.filter((id) => id !== cat.id));
      return;
    }
    if (!cat.isActive) {
      onToast('لا يمكن تعيين تصنيف معطل. فعّله أولًا من زر التعديل.');
      return;
    }
    onChange([...selectedIds, cat.id]);
  };

  const handleCreateCategory = async () => {
    const nameAr = newNameAr.trim();
    if (nameAr.length < 2) {
      onToast('اكتب اسم التصنيف بالعربية (حرفان على الأقل).');
      return;
    }
    setCreating(true);
    try {
      const res = await apiRequest<{ category: RestaurantCategory }>(
        'admin',
        '/api/admin/restaurant-categories',
        {
          method: 'POST',
          body: JSON.stringify({
            nameAr,
            nameEn: newNameEn.trim() || undefined,
            imageUrl: newImageUrl.trim() || undefined,
            isActive: true,
          }),
        }
      );
      await onCategoriesUpdated();
      if (!selectedIds.includes(res.category.id)) {
        onChange([...selectedIds, res.category.id]);
      }
      setNewNameAr('');
      setNewNameEn('');
      setNewImageUrl('');
      setShowNew(false);
      onToast(`تم إنشاء تصنيف «${res.category.nameAr}» وتعيينه للمطعم.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إنشاء التصنيف.');
    } finally {
      setCreating(false);
    }
  };

  const startEditCategory = (cat: AdminCategoryOption) => {
    setEditingCatId(cat.id);
    setEditNameAr(cat.nameAr);
    setEditNameEn(cat.nameEn || '');
    setEditImageUrl(cat.imageUrl || '');
    setEditIsActive(cat.isActive);
  };

  const handleSaveEditCategory = async () => {
    if (!editingCatId) return;
    const nameAr = editNameAr.trim();
    if (nameAr.length < 2) {
      onToast('اسم التصنيف بالعربية يجب أن يكون حرفين على الأقل.');
      return;
    }
    setSavingEdit(true);
    try {
      await apiRequest('admin', `/api/admin/restaurant-categories/${editingCatId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nameAr,
          nameEn: editNameEn.trim(),
          imageUrl: editImageUrl.trim(),
          isActive: editIsActive,
        }),
      });
      await onCategoriesUpdated();
      setEditingCatId(null);
      onToast('تم تحديث التصنيف ومزامنته مع جميع الأنظمة.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث التصنيف.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteCategory = async (cat: AdminCategoryOption) => {
    try {
      await apiRequest('admin', `/api/admin/restaurant-categories/${cat.id}`, {
        method: 'DELETE',
      });
      if (selectedIds.includes(cat.id)) {
        onChange(selectedIds.filter((id) => id !== cat.id));
      }
      if (editingCatId === cat.id) setEditingCatId(null);
      await onCategoriesUpdated();
      onToast(`تم حذف تصنيف «${cat.nameAr}».`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'لا يمكن حذف تصنيف مرتبط بمطاعم.');
    }
  };

  const selectedCats = selectedIds
    .map((id) => categories.find((c) => c.id === id))
    .filter((c): c is AdminCategoryOption => Boolean(c));

  return (
    <div className="rounded-xl border border-[#E2E4E9] bg-[#F8F9FB] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-bold text-[#0F141A]">{label} *</div>
          <p className="text-[11px] text-[#5B5E63] mt-0.5">
            يمكنك اختيار أكثر من تصنيف للمطعم الواحد أو إضافة تصنيف جديد فورًا (منفصل عن أقسام المنيو).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0F141A] text-white text-xs font-bold hover:bg-[#B85A14] cursor-pointer"
        >
          {showNew ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showNew ? 'إلغاء' : 'إضافة تصنيف جديد'}</span>
        </button>
      </div>

      {/* Selected chips summary */}
      {selectedCats.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-[#5B5E63] ml-1">المختارة ({selectedCats.length}):</span>
          {selectedCats.map((cat) => (
            <span
              key={cat.id}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#B85A14] text-white text-xs font-bold"
            >
              <span>{cat.nameAr}</span>
              <button
                type="button"
                onClick={() => onChange(selectedIds.filter((id) => id !== cat.id))}
                className="hover:text-white/70 cursor-pointer"
                aria-label={`إزالة ${cat.nameAr}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Inline Add New Category */}
      {showNew && (
        <div className="rounded-xl border border-[#D4D7DD] bg-white p-3 space-y-2.5">
          <div className="text-xs font-bold text-[#0F141A]">تصنيف مطاعم جديد</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              placeholder="الاسم بالعربية * (مثال: برجر)"
              value={newNameAr}
              onChange={(e) => setNewNameAr(e.target.value)}
              className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs"
            />
            <input
              dir="ltr"
              placeholder="English name (optional)"
              value={newNameEn}
              onChange={(e) => setNewNameEn(e.target.value)}
              className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs text-right"
            />
            <div className="flex items-center gap-1.5">
              <input
                dir="ltr"
                placeholder="رابط الصورة (اختياري)"
                value={newImageUrl}
                onChange={(e) => setNewImageUrl(e.target.value)}
                className="flex-1 min-w-0 h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs text-right"
              />
              <input
                ref={newFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadImage(file, 'new');
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploadingNew}
                onClick={() => newFileRef.current?.click()}
                title="رفع صورة التصنيف"
                className="h-9 px-2.5 rounded-lg border border-[#D4D7DD] hover:bg-[#F8F9FB] text-xs cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateCategory}
              className="inline-flex items-center gap-1 h-8 px-3.5 rounded-lg bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D625B] disabled:opacity-60 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creating ? 'جارٍ الإضافة...' : 'إنشاء وتعيين للمطعم'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Existing Categories Multi-select Grid */}
      {categories.length === 0 ? (
        <div className="text-xs text-[#5B5E63] py-2">
          لا توجد تصنيفات بعد — استخدم «إضافة تصنيف جديد» أعلاه لإنشاء أول تصنيف.
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {categories.map((cat) => {
            const active = selectedIds.includes(cat.id);
            return (
              <div
                key={cat.id}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                  active
                    ? 'bg-[#FFF7ED] border-[#B85A14] text-[#0F141A]'
                    : 'bg-white border-[#D4D7DD] text-[#3C3F44]'
                } ${!cat.isActive && !active ? 'opacity-60' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  className="inline-flex items-center gap-1.5 font-bold cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border ${
                      active
                        ? 'bg-[#B85A14] border-[#B85A14] text-white'
                        : 'border-[#C7CAD1] bg-white'
                    }`}
                  >
                    {active && <Check className="w-3 h-3" />}
                  </span>
                  {cat.imageUrl && (
                    <img
                      src={cat.imageUrl}
                      alt=""
                      className="w-5 h-5 rounded object-cover border border-[#E2E4E9]"
                    />
                  )}
                  <span>{cat.nameAr}</span>
                  {cat.nameEn && <span className="text-[10px] text-[#6B7280] font-normal">({cat.nameEn})</span>}
                  {!cat.isActive && <span className="text-[10px] text-[#B91C1C]">معطل</span>}
                </button>
                <button
                  type="button"
                  onClick={() => startEditCategory(cat)}
                  title="تعديل التصنيف"
                  className="p-0.5 text-[#5B5E63] hover:text-[#B85A14] cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Inline Edit Existing Category */}
      {editingCatId && (
        <div className="rounded-xl border border-[#B85A14]/40 bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#0F141A]">تعديل بيانات التصنيف</div>
            <button
              type="button"
              onClick={() => setEditingCatId(null)}
              className="text-xs text-[#5B5E63] hover:text-[#0F141A] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              placeholder="الاسم بالعربية *"
              value={editNameAr}
              onChange={(e) => setEditNameAr(e.target.value)}
              className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs"
            />
            <input
              dir="ltr"
              placeholder="English name"
              value={editNameEn}
              onChange={(e) => setEditNameEn(e.target.value)}
              className="h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs text-right"
            />
            <div className="flex items-center gap-1.5">
              <input
                dir="ltr"
                placeholder="رابط الصورة"
                value={editImageUrl}
                onChange={(e) => setEditImageUrl(e.target.value)}
                className="flex-1 min-w-0 h-9 rounded-lg border border-[#D4D7DD] px-2.5 text-xs text-right"
              />
              <input
                ref={editFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadImage(file, 'edit');
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploadingEdit}
                onClick={() => editFileRef.current?.click()}
                title="تغيير صورة التصنيف"
                className="h-9 px-2.5 rounded-lg border border-[#D4D7DD] hover:bg-[#F8F9FB] text-xs cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
              />
              <span>التصنيف مفعل ويظهر في تطبيق العميل</span>
            </label>
            <div className="flex items-center gap-2">
              {(() => {
                const targetCat = categories.find((c) => c.id === editingCatId);
                if (!targetCat || (targetCat.restaurantCount ?? 0) > 0) return null;
                return (
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(targetCat)}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#B91C1C]/30 text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                );
              })()}
              <button
                type="button"
                disabled={savingEdit}
                onClick={handleSaveEditCategory}
                className="h-8 px-3.5 rounded-lg bg-[#B85A14] text-white text-xs font-bold hover:bg-[#9A490E] disabled:opacity-60 cursor-pointer"
              >
                {savingEdit ? 'جارٍ الحفظ...' : 'حفظ التعديل'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
