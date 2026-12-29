import {
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { CustomizationGroup, MenuItem } from '../../../shared-backend/types.ts';
import { ImageUploader } from '../ImageUploader.tsx';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatEgp } from '../lib/format.ts';

interface SizeDraft {
  id: string;
  name: string;
  price: number;
  isAvailable: boolean;
}

interface ExtraDraft {
  id: string;
  name: string;
  priceDelta: number;
  isAvailable: boolean;
}

interface Props {
  menuItems: MenuItem[];
  foodCategories: string[];
  syncStatus?: {
    storageMode: 'supabase' | 'local_json' | 'demo_isolated';
    supabaseConfigured: boolean;
  };
  onUpdated: () => Promise<void> | void;
  onToast: (msg: string) => void;
}

const makeId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function isSizesGroup(g: CustomizationGroup): boolean {
  return g.id.startsWith('sizes_') || g.name.includes('الحجم') || g.name.includes('المقاس');
}

function isExtrasGroup(g: CustomizationGroup): boolean {
  return g.id.startsWith('extras_') || g.name.includes('إضاف');
}

export function GreenMenuSection({
  menuItems,
  foodCategories,
  syncStatus,
  onUpdated,
  onToast,
}: Props) {
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [confirmDeleteMenuId, setConfirmDeleteMenuId] = useState<string | null>(null);
  const [menuStatusFilter, setMenuStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState<string>('all');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [renamingCategory, setRenamingCategory] = useState<{ oldName: string; newName: string } | null>(null);
  const [savingMenu, setSavingMenu] = useState(false);

  const [menuForm, setMenuForm] = useState({
    name: '',
    category: foodCategories[0] || 'أطباق رئيسية',
    description: '',
    basePrice: 120,
    imageUrl: '',
    isEnabled: true,
  });

  // Sizes & extras builders
  const [sizes, setSizes] = useState<SizeDraft[]>([]);
  const [sizesRequired, setSizesRequired] = useState(true);
  const [extras, setExtras] = useState<ExtraDraft[]>([]);
  const [extrasRequired, setExtrasRequired] = useState(false);
  const [otherGroups, setOtherGroups] = useState<CustomizationGroup[]>([]);

  const resetMenuForm = () => {
    setEditingMenuId(null);
    setMenuForm({
      name: '',
      category: foodCategories[0] || 'أطباق رئيسية',
      description: '',
      basePrice: 120,
      imageUrl: '',
      isEnabled: true,
    });
    setSizes([]);
    setSizesRequired(true);
    setExtras([]);
    setExtrasRequired(false);
    setOtherGroups([]);
  };

  const handleStartEdit = (item: MenuItem) => {
    setEditingMenuId(item.id);
    const enabled = item.isActive !== false && item.isSoldOut !== true && item.isAvailable !== false;
    setMenuForm({
      name: item.name,
      category: item.category,
      description: item.description || '',
      basePrice: item.basePrice,
      imageUrl: item.imageUrl || '',
      isEnabled: enabled,
    });

    const groups = Array.isArray(item.customizationGroups) ? item.customizationGroups : [];
    const sGrp = groups.find(isSizesGroup);
    const eGrp = groups.find(isExtrasGroup);
    setSizes(
      sGrp
        ? sGrp.options.map((o) => ({
            id: o.id,
            name: o.name,
            price: Math.max(0, Math.round((item.basePrice + o.priceDelta) * 100) / 100),
            isAvailable: o.isAvailable !== false,
          }))
        : []
    );
    setSizesRequired(sGrp ? Boolean(sGrp.required) : true);
    setExtras(
      eGrp
        ? eGrp.options.map((o) => ({
            id: o.id,
            name: o.name,
            priceDelta: Math.max(0, o.priceDelta),
            isAvailable: o.isAvailable !== false,
          }))
        : []
    );
    setExtrasRequired(eGrp ? Boolean(eGrp.required) : false);
    setOtherGroups(groups.filter((g) => g !== sGrp && g !== eGrp));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const buildCustomizationGroups = (effectiveBasePrice: number): CustomizationGroup[] => {
    const groups: CustomizationGroup[] = [];
    const cleanSizes = sizes.filter((s) => s.name.trim().length > 0);
    if (cleanSizes.length > 0) {
      groups.push({
        id: editingMenuId ? `sizes_${editingMenuId}` : makeId('sizes'),
        name: 'اختر الحجم',
        type: 'single',
        required: sizesRequired,
        minSelect: sizesRequired ? 1 : 0,
        maxSelect: 1,
        options: cleanSizes.map((s) => ({
          id: s.id,
          name: s.name.trim(),
          priceDelta: Math.round((Number(s.price) - effectiveBasePrice) * 100) / 100,
          isAvailable: s.isAvailable,
        })),
      });
    }
    const cleanExtras = extras.filter((ex) => ex.name.trim().length > 0);
    if (cleanExtras.length > 0) {
      groups.push({
        id: editingMenuId ? `extras_${editingMenuId}` : makeId('extras'),
        name: 'إضافات اختيارية',
        type: 'multiple',
        required: extrasRequired,
        minSelect: extrasRequired ? 1 : 0,
        maxSelect: cleanExtras.length,
        options: cleanExtras.map((ex) => ({
          id: ex.id,
          name: ex.name.trim(),
          priceDelta: Math.max(0, Math.round(Number(ex.priceDelta) * 100) / 100),
          isAvailable: ex.isAvailable,
        })),
      });
    }
    return [...groups, ...otherGroups];
  };

  const handleSaveMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMenu) return;
    const cleanSizes = sizes.filter((s) => s.name.trim().length > 0);
    const basePriceNum = Number(menuForm.basePrice);
    const effectiveBase =
      cleanSizes.length > 0 && (!Number.isFinite(basePriceNum) || basePriceNum <= 0)
        ? Math.min(...cleanSizes.map((s) => Math.max(1, Number(s.price))))
        : basePriceNum;

    if (!menuForm.name.trim()) {
      onToast('يرجى إدخال اسم الصنف.');
      return;
    }
    if (!Number.isFinite(effectiveBase) || effectiveBase <= 0) {
      onToast('يرجى إدخال سعر أساسي صحيح أو إضافة حجم بسعر أكبر من صفر.');
      return;
    }

    setSavingMenu(true);
    try {
      const payload = {
        name: menuForm.name.trim(),
        category: menuForm.category,
        description: menuForm.description.trim(),
        basePrice: effectiveBase,
        imageUrl: menuForm.imageUrl.trim(),
        isActive: menuForm.isEnabled,
        isSoldOut: !menuForm.isEnabled,
        isAvailable: menuForm.isEnabled,
        customizationGroups: buildCustomizationGroups(effectiveBase),
      };
      if (editingMenuId) {
        await apiRequest('restaurant', `/api/restaurant/menu/${editingMenuId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('تم حفظ تعديلات الصنف ومزامنتها فورًا مع تطبيق العملاء.');
      } else {
        await apiRequest('restaurant', '/api/restaurant/menu', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('تم إضافة الصنف الجديد ومزامنته فورًا مع تطبيق العملاء.');
      }
      resetMenuForm();
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حفظ الصنف.');
    } finally {
      setSavingMenu(false);
    }
  };

  const handleDeleteMenuItem = async (id: string) => {
    try {
      await apiRequest('restaurant', `/api/restaurant/menu/${id}`, { method: 'DELETE' });
      setConfirmDeleteMenuId(null);
      if (editingMenuId === id) resetMenuForm();
      onToast('تم حذف الصنف نهائيًا واختفاؤه من قائمة العملاء.');
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف الصنف.');
    }
  };

  const handleToggleItemEnabled = async (item: MenuItem) => {
    const currentlyEnabled = item.isActive !== false && item.isSoldOut !== true && item.isAvailable !== false;
    const nextEnabled = !currentlyEnabled;
    try {
      await apiRequest('restaurant', `/api/restaurant/menu/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: nextEnabled,
          isSoldOut: !nextEnabled,
          isAvailable: nextEnabled,
        }),
      });
      onToast(nextEnabled ? `تم تفعيل «${item.name}».` : `تم تعطيل «${item.name}».`);
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الصنف.');
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (name.length < 2) return;
    try {
      await apiRequest('restaurant', '/api/restaurant/menu-categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setNewCategoryName('');
      onToast(`تم إضافة تصنيف «${name}».`);
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إضافة التصنيف.');
    }
  };

  const handleRenameCategory = async () => {
    if (!renamingCategory || renamingCategory.newName.trim().length < 2) return;
    try {
      await apiRequest('restaurant', '/api/restaurant/menu-categories', {
        method: 'PATCH',
        body: JSON.stringify({
          oldName: renamingCategory.oldName,
          newName: renamingCategory.newName.trim(),
        }),
      });
      setRenamingCategory(null);
      onToast('تم تعديل اسم التصنيف ومزامنته.');
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تعديل التصنيف.');
    }
  };

  const handleDeleteCategory = async (name: string) => {
    try {
      await apiRequest('restaurant', `/api/restaurant/menu-categories/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      onToast(`تم حذف تصنيف «${name}».`);
      await onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف التصنيف.');
    }
  };

  const isItemEnabled = (m: MenuItem) => m.isActive !== false && m.isSoldOut !== true && m.isAvailable !== false;

  const filteredItems = menuItems.filter((item) => {
    if (menuCategoryFilter !== 'all' && item.category !== menuCategoryFilter) return false;
    if (menuStatusFilter === 'active') return isItemEnabled(item);
    if (menuStatusFilter === 'inactive') return !isItemEnabled(item);
    return true;
  });

  const activeCount = menuItems.filter(isItemEnabled).length;
  const inactiveCount = menuItems.length - activeCount;

  return (
    <div className="space-y-4">
      {/* Compact Green Header */}
      <div className="rounded-xl border border-[#86EFAC] bg-[#F0FDF4] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#15803D] text-white flex items-center justify-center shrink-0">
            <UtensilsCrossed className="w-4 h-4" />
          </div>
          <h2 className="font-display font-bold text-base text-[#14532D]">إدارة المنيو</h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold">
          <span className="px-2 py-0.5 rounded bg-white border border-[#BBF7D0] text-[#14532D] tabular-nums">
            الكل: {menuItems.length}
          </span>
          <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#166534] tabular-nums">
            مفعّل: {activeCount}
          </span>
          <span className="px-2 py-0.5 rounded bg-[#F1F5F9] text-[#475569] tabular-nums">
            معطّل: {inactiveCount}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Form Column */}
        <div className="lg:col-span-5 space-y-4 h-fit">
          <form
            onSubmit={handleSaveMenuItem}
            className="bg-white rounded-xl border-2 border-[#BBF7D0] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#DCFCE7]">
              <h3 className="font-display font-bold text-base text-[#14532D]">
                {editingMenuId ? 'تعديل الصنف' : 'إضافة صنف جديد'}
              </h3>
              {editingMenuId && (
                <button
                  type="button"
                  onClick={resetMenuForm}
                  className="text-xs font-semibold text-[#166534] hover:text-[#14532D] inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>إلغاء</span>
                </button>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#14532D]">اسم الصنف *</label>
              <input
                required
                placeholder="مثال: بيتزا مارجريتا، شاورما فراخ..."
                value={menuForm.name}
                onChange={(e) => setMenuForm({ ...menuForm, name: e.target.value })}
                className="w-full h-10 rounded-xl border border-[#BBF7D0] px-3 text-sm focus:border-[#15803D] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#14532D]">التصنيف</label>
                <select
                  value={menuForm.category}
                  onChange={(e) => setMenuForm({ ...menuForm, category: e.target.value })}
                  className="w-full h-10 rounded-xl border border-[#BBF7D0] px-3 text-sm bg-[#F0FDF4] focus:border-[#15803D] focus:outline-none"
                >
                  {foodCategories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#14532D]">السعر الأساسي (ج.م) *</label>
                <input
                  required={sizes.length === 0}
                  type="number"
                  min={0}
                  step="0.5"
                  value={menuForm.basePrice}
                  onChange={(e) => setMenuForm({ ...menuForm, basePrice: Number(e.target.value) })}
                  className="w-full h-10 rounded-xl border border-[#BBF7D0] px-3 text-sm tabular-nums focus:border-[#15803D] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#14532D]">الوصف (اختياري)</label>
              <textarea
                rows={2}
                placeholder="وصف مختصر للصنف..."
                value={menuForm.description}
                onChange={(e) => setMenuForm({ ...menuForm, description: e.target.value })}
                className="w-full rounded-xl border border-[#BBF7D0] px-3 py-1.5 text-sm focus:border-[#15803D] focus:outline-none"
              />
            </div>

            {/* Sizes Builder */}
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
                  <Layers className="w-4 h-4 text-[#15803D]" />
                  <span>الأحجام والأسعار (اختياري)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSizes((prev) => [
                      ...prev,
                      {
                        id: makeId('sz'),
                        name: prev.length === 0 ? 'صغير' : prev.length === 1 ? 'وسط' : 'كبير',
                        price: Math.max(10, Number(menuForm.basePrice) || 100),
                        isAvailable: true,
                      },
                    ])
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>إضافة حجم</span>
                </button>
              </div>
              {sizes.length > 0 && (
                <>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-[#166534] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sizesRequired}
                      onChange={(e) => setSizesRequired(e.target.checked)}
                    />
                    <span>إلزام العميل باختيار حجم قبل الإضافة للسلة</span>
                  </label>
                  <div className="space-y-2">
                    {sizes.map((s) => (
                      <div key={s.id} className="flex items-center gap-2">
                        <input
                          placeholder="اسم الحجم (مثال: كبير)"
                          value={s.name}
                          onChange={(e) =>
                            setSizes((prev) => prev.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))
                          }
                          className="flex-1 h-9 rounded-lg border border-[#BBF7D0] bg-white px-2.5 text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          placeholder="السعر"
                          value={s.price}
                          onChange={(e) =>
                            setSizes((prev) =>
                              prev.map((x) => (x.id === s.id ? { ...x, price: Number(e.target.value) } : x))
                            )
                          }
                          className="w-24 h-9 rounded-lg border border-[#BBF7D0] bg-white px-2 text-xs tabular-nums text-center"
                        />
                        <button
                          type="button"
                          onClick={() => setSizes((prev) => prev.filter((x) => x.id !== s.id))}
                          className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                          aria-label="حذف الحجم"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Optional Extras Builder */}
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#14532D]">
                  <Sparkles className="w-4 h-4 text-[#15803D]" />
                  <span>الإضافات الاختيارية</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setExtras((prev) => [
                      ...prev,
                      { id: makeId('ex'), name: '', priceDelta: 15, isAvailable: true },
                    ])
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>إضافة خيار</span>
                </button>
              </div>
              {extras.length > 0 && (
                <>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-[#166534] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={extrasRequired}
                      onChange={(e) => setExtrasRequired(e.target.checked)}
                    />
                    <span>إجباري (دعها غير محددة لإبقاء الإضافات اختيارية)</span>
                  </label>
                  <div className="space-y-2">
                    {extras.map((ex) => (
                      <div key={ex.id} className="flex items-center gap-1.5">
                        <input
                          placeholder="اسم الإضافة (مثال: جبنة إضافية)"
                          value={ex.name}
                          onChange={(e) =>
                            setExtras((prev) =>
                              prev.map((x) => (x.id === ex.id ? { ...x, name: e.target.value } : x))
                            )
                          }
                          className="flex-1 h-9 rounded-lg border border-[#BBF7D0] bg-white px-2.5 text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          placeholder="+السعر"
                          value={ex.priceDelta}
                          onChange={(e) =>
                            setExtras((prev) =>
                              prev.map((x) => (x.id === ex.id ? { ...x, priceDelta: Number(e.target.value) } : x))
                            )
                          }
                          className="w-20 h-9 rounded-lg border border-[#BBF7D0] bg-white px-2 text-xs tabular-nums text-center"
                        />
                        <label className="text-[10px] font-semibold text-[#166534] flex items-center gap-1 px-1 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={ex.isAvailable}
                            onChange={(e) =>
                              setExtras((prev) =>
                                prev.map((x) => (x.id === ex.id ? { ...x, isAvailable: e.target.checked } : x))
                              )
                            }
                          />
                          <span>متاح</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setExtras((prev) => prev.filter((x) => x.id !== ex.id))}
                          className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer"
                          aria-label="حذف الإضافة"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2.5 cursor-pointer text-xs font-bold text-[#14532D]">
              <input
                type="checkbox"
                checked={menuForm.isEnabled}
                onChange={(e) => setMenuForm({ ...menuForm, isEnabled: e.target.checked })}
              />
              <span>مفعّل وظاهر للعملاء</span>
            </label>

            {/* Optional Image Uploader */}
            <div className="space-y-1.5">
              <ImageUploader
                label="صورة الصنف (اختياري)"
                value={menuForm.imageUrl}
                onChange={(url) => setMenuForm({ ...menuForm, imageUrl: url })}
              />
              {menuForm.imageUrl && (
                <button
                  type="button"
                  onClick={() => setMenuForm({ ...menuForm, imageUrl: '' })}
                  className="text-xs font-semibold text-[#B91C1C] hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>إزالة الصورة الحالية</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={savingMenu}
              className="w-full h-11 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {editingMenuId ? <Edit3 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {savingMenu
                  ? 'جارٍ الحفظ والمزامنة...'
                  : editingMenuId
                    ? 'حفظ تعديلات الصنف'
                    : 'إضافة الصنف للقائمة'}
              </span>
            </button>
          </form>

          {/* Green Category Management Card */}
          <div className="bg-white rounded-2xl border border-[#BBF7D0] p-5 space-y-3">
            <h3 className="font-display font-bold text-base text-[#14532D]">إدارة تصنيفات المنيو</h3>
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="تصنيف جديد (مثل: مشروبات ساخنة)"
                className="flex-1 h-9 rounded-xl border border-[#BBF7D0] px-3 text-xs bg-[#F0FDF4]"
              />
              <button
                type="submit"
                className="h-9 px-3.5 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-bold cursor-pointer"
              >
                إضافة
              </button>
            </form>
            <div className="flex flex-wrap gap-2">
              {foodCategories.map((cat) => {
                const count = menuItems.filter((m) => m.category === cat).length;
                const isRenaming = renamingCategory?.oldName === cat;
                if (isRenaming) {
                  return (
                    <div key={cat} className="flex items-center gap-1 bg-[#F0FDF4] border border-[#86EFAC] rounded-lg px-2 py-1">
                      <input
                        value={renamingCategory.newName}
                        onChange={(e) => setRenamingCategory({ oldName: cat, newName: e.target.value })}
                        className="h-6 w-28 text-xs px-1.5 rounded border border-[#BBF7D0] bg-white"
                      />
                      <button
                        type="button"
                        onClick={handleRenameCategory}
                        className="text-[11px] font-bold text-[#15803D] px-1 cursor-pointer"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingCategory(null)}
                        className="text-[11px] text-[#5B5E63] px-1 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  );
                }
                return (
                  <div
                    key={cat}
                    className="inline-flex items-center gap-1.5 bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg px-2.5 py-1 text-xs"
                  >
                    <span className="font-semibold text-[#14532D]">{cat}</span>
                    <span className="text-[11px] text-[#166534] tabular-nums">({count})</span>
                    <button
                      type="button"
                      onClick={() => setRenamingCategory({ oldName: cat, newName: cat })}
                      className="text-[#166534] hover:text-[#14532D] cursor-pointer"
                      aria-label={`تعديل ${cat}`}
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    {count === 0 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        className="text-[#B91C1C] hover:opacity-75 cursor-pointer"
                        aria-label={`حذف ${cat}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Items List Column */}
        <div className="lg:col-span-7 space-y-3">
          <div className="bg-white rounded-xl border border-[#BBF7D0] p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'active', label: 'مفعّل' },
                  { id: 'inactive', label: 'معطّل' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setMenuStatusFilter(f.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    menuStatusFilter === f.id
                      ? 'bg-[#15803D] text-white'
                      : 'bg-[#F0FDF4] text-[#166534] hover:bg-[#DCFCE7]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <select
              value={menuCategoryFilter}
              onChange={(e) => setMenuCategoryFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#BBF7D0] px-2.5 text-xs bg-[#F0FDF4] text-[#14532D]"
            >
              <option value="all">كل التصنيفات</option>
              {foodCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5">
            {filteredItems.map((item) => {
              const enabled = isItemEnabled(item);
              const sGrp = (item.customizationGroups || []).find(isSizesGroup);
              const eGrp = (item.customizationGroups || []).find(isExtrasGroup);
              return (
                <div
                  key={item.id}
                  className={`bg-white rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors ${
                    !enabled
                      ? 'border-[#CBD5E1] opacity-75'
                      : 'border-[#BBF7D0] hover:border-[#15803D]'
                  }`}
                >
                  {item.imageUrl ? (
                    <ImageWithFallback
                      src={item.imageUrl}
                      alt={item.name}
                      className={`w-16 h-16 rounded-lg object-cover bg-[#F0FDF4] shrink-0 ${
                        !enabled ? 'grayscale opacity-70' : ''
                      }`}
                    />
                  ) : null}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-[#5B5E63]">
                      <span className="font-semibold text-[#166534]">{item.category}</span>
                      {enabled ? (
                        <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#166534] font-bold">مفعّل</span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569] font-bold">معطّل</span>
                      )}
                      {sGrp && sGrp.options.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] font-bold">
                          {sGrp.options.length} أحجام
                        </span>
                      )}
                      {eGrp && eGrp.options.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] font-bold">
                          {eGrp.options.length} إضافات
                        </span>
                      )}
                    </div>
                    <div className="font-display font-bold text-sm truncate mt-0.5 text-[#111315]">
                      {item.name}
                    </div>
                    <div className="text-xs font-extrabold text-[#15803D] tabular-nums mt-0.5">
                      {formatEgp(item.basePrice)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleItemEnabled(item)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer inline-flex items-center gap-1 border transition-colors ${
                        enabled
                          ? 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC] hover:bg-[#BBF7D0]'
                          : 'bg-[#14532D] text-white border-[#14532D]'
                      }`}
                    >
                      {enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{enabled ? 'مفعّل' : 'تفعيل'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEdit(item)}
                      className="p-2 rounded-lg text-[#15803D] hover:bg-[#DCFCE7] cursor-pointer"
                      aria-label="تعديل"
                      title="تعديل الصنف"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {confirmDeleteMenuId === item.id ? (
                      <div className="inline-flex items-center gap-1 bg-[#FEF2F2] border border-[#FCA5A5] rounded-lg px-2 py-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteMenuItem(item.id)}
                          className="text-xs font-bold text-[#B91C1C] cursor-pointer"
                        >
                          تأكيد الحذف
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMenuId(null)}
                          className="text-xs text-[#5B5E63] px-1 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMenuId(item.id)}
                        className="p-2 rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                        aria-label="حذف"
                        title="حذف الصنف"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredItems.length === 0 && (
              <div className="bg-white rounded-2xl border border-[#BBF7D0] p-8 text-center text-sm text-[#166534]">
                لا توجد أصناف مطابقة للفلتر الحالي. أضف أول صنف من النموذج الأخضر.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
