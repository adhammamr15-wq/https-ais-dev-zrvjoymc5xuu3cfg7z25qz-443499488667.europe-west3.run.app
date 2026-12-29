import { Check, Minus, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CustomizationGroup, MenuItem, OrderSelectedOption } from '../../../shared-backend/types.ts';
import { ImageWithFallback } from '../../components/ImageWithFallback.tsx';
import { formatEgp } from '../../lib/format.ts';

export interface CartDraft {
  id: string;
  restaurantId: string;
  restaurantName: string;
  menuItem: MenuItem;
  quantity: number;
  hasIndependentSizes?: boolean;
  selectedOptionIds: string[];
  selectedOptionSelections: Array<{ optionId: string; quantity: number }>;
  selectedOptions: OrderSelectedOption[];
  unitPrice: number;
  lineTotal: number;
  notes: string;
}

export function isSizeGroup(grp: CustomizationGroup): boolean {
  return (
    grp.id.startsWith('sizes_') ||
    grp.name.includes('الحجم') ||
    grp.name.includes('المقاس') ||
    grp.name.includes('أحجام')
  );
}

export function isAddonGroup(grp: CustomizationGroup): boolean {
  return (
    !isSizeGroup(grp) &&
    (grp.type === 'multiple' || grp.id.startsWith('extras_') || grp.name.includes('إضاف'))
  );
}

export function DishModal({
  item,
  restaurantName,
  onClose,
  onAdd,
}: {
  item: MenuItem;
  restaurantName: string;
  onClose: () => void;
  onAdd: (draft: CartDraft) => void;
}) {
  // Per-option quantity map for sizes & add-ons (and 1/0 for single radio options)
  const [qtyByOption, setQtyByOption] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const grp of item.customizationGroups) {
      if (grp.required && grp.options.length > 0) {
        const firstAvailable = grp.options.find((o) => o.isAvailable);
        if (firstAvailable) init[firstAvailable.id] = 1;
      }
    }
    return init;
  });
  const [baseQuantity, setBaseQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const sizeGroups = useMemo(
    () => item.customizationGroups.filter(isSizeGroup),
    [item.customizationGroups]
  );
  const hasSizeGroups = sizeGroups.some((g) => g.options.length > 0);

  const computed = useMemo(() => {
    const opts: OrderSelectedOption[] = [];
    const ids: string[] = [];
    const selections: Array<{ optionId: string; quantity: number }> = [];

    let hasPickedSize = false;
    let totalSizeQty = 0;
    let sizesTotal = 0;
    let addonsTotal = 0;
    let regularSingleDelta = 0;

    for (const grp of item.customizationGroups) {
      const sizeGrp = isSizeGroup(grp);
      const addonGrp = isAddonGroup(grp);

      for (const opt of grp.options) {
        const q = Math.max(0, Math.floor(qtyByOption[opt.id] || 0));
        if (q <= 0 || !opt.isAvailable) continue;

        ids.push(opt.id);
        selections.push({ optionId: opt.id, quantity: q });

        if (sizeGrp) {
          hasPickedSize = true;
          const sizeUnitPrice = Math.max(0, Math.round((item.basePrice + opt.priceDelta) * 100) / 100);
          const optTotal = Math.round(sizeUnitPrice * q * 100) / 100;
          totalSizeQty += q;
          sizesTotal += optTotal;
          opts.push({
            groupId: grp.id,
            groupName: grp.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: q,
            kind: 'size',
            optionUnitPrice: sizeUnitPrice,
            optionTotal: optTotal,
          });
        } else if (addonGrp) {
          const addonUnitPrice = Math.max(0, Math.round(opt.priceDelta * 100) / 100);
          const optTotal = Math.round(addonUnitPrice * q * 100) / 100;
          addonsTotal += optTotal;
          opts.push({
            groupId: grp.id,
            groupName: grp.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: q,
            kind: 'addon',
            optionUnitPrice: addonUnitPrice,
            optionTotal: optTotal,
          });
        } else {
          const optTotal = Math.round(opt.priceDelta * q * 100) / 100;
          regularSingleDelta += optTotal;
          opts.push({
            groupId: grp.id,
            groupName: grp.name,
            optionId: opt.id,
            optionName: opt.name,
            priceDelta: opt.priceDelta,
            quantity: q,
            kind: 'option',
            optionUnitPrice: opt.priceDelta,
            optionTotal: optTotal,
          });
        }
      }
    }

    const useIndependentSizes = hasSizeGroups && hasPickedSize && totalSizeQty > 0;
    const effectiveQty = useIndependentSizes ? totalSizeQty : baseQuantity;
    const lineTotal = useIndependentSizes
      ? Math.round((sizesTotal + addonsTotal + regularSingleDelta) * 100) / 100
      : Math.round((Math.max(0, item.basePrice) * baseQuantity + addonsTotal + regularSingleDelta) * 100) / 100;
    const unitPrice = effectiveQty > 0 ? Math.round((lineTotal / effectiveQty) * 100) / 100 : item.basePrice;

    return {
      selectedOptions: opts,
      selectedOptionIds: ids,
      selectedOptionSelections: selections,
      hasIndependentSizes: useIndependentSizes,
      effectiveQty,
      unitPrice,
      lineTotal,
      sizesTotal,
      addonsTotal,
    };
  }, [item, qtyByOption, baseQuantity]);

  const setOptionQty = (optionId: string, nextQty: number) => {
    setError('');
    setQtyByOption((prev) => {
      const clamped = Math.max(0, Math.min(50, Math.floor(nextQty)));
      if (clamped === 0) {
        const copy = { ...prev };
        delete copy[optionId];
        return copy;
      }
      return { ...prev, [optionId]: clamped };
    });
  };

  const selectSingleOption = (grp: CustomizationGroup, optionId: string) => {
    setError('');
    setQtyByOption((prev) => {
      const next = { ...prev };
      const wasActive = (prev[optionId] || 0) > 0;
      for (const o of grp.options) delete next[o.id];
      if (!wasActive || grp.required) next[optionId] = 1;
      return next;
    });
  };

  const isItemUnavailable =
    !item.isAvailable || item.isSoldOut === true || item.isActive === false;

  const handleConfirm = () => {
    if (isItemUnavailable) {
      setError('هذا الصنف غير متوفر حاليًا.');
      return;
    }
    for (const grp of item.customizationGroups) {
      const pickedSum = grp.options.reduce((s, o) => s + (qtyByOption[o.id] || 0), 0);
      if (grp.required && pickedSum < Math.max(1, grp.minSelect)) {
        setError(`يرجى اختيار كمية واحدة على الأقل في "${grp.name}".`);
        return;
      }
    }
    onAdd({
      id: `${item.id}_${computed.selectedOptionSelections.map((s) => `${s.optionId}x${s.quantity}`).sort().join('-')}_${Date.now()}`,
      restaurantId: item.restaurantId,
      restaurantName,
      menuItem: item,
      quantity: computed.effectiveQty,
      hasIndependentSizes: computed.hasIndependentSizes,
      selectedOptionIds: computed.selectedOptionIds,
      selectedOptionSelections: computed.selectedOptionSelections,
      selectedOptions: computed.selectedOptions,
      unitPrice: computed.unitPrice,
      lineTotal: computed.lineTotal,
      notes: notes.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden flex flex-col shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {item.imageUrl ? (
          <div className="relative aspect-[16/9] bg-[#F1F0EC] shrink-0">
            <ImageWithFallback
              src={item.imageUrl}
              alt={item.name}
              className={`w-full h-full object-cover ${isItemUnavailable ? 'grayscale opacity-70' : ''}`}
            />
            {isItemUnavailable && (
              <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                <span className="px-4 py-1.5 rounded-full bg-[#B91C1C] text-white text-sm font-extrabold shadow-lg">
                  غير متوفر
                </span>
              </div>
            )}
            <button
              onClick={onClose}
              aria-label="إغلاق"
              className="absolute top-3 left-3 w-9 h-9 rounded-full bg-white/95 text-[#111315] flex items-center justify-center shadow-md hover:bg-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between px-5 pt-4 pb-2 border-b border-[#F2F1EC] shrink-0">
            <span className="text-xs font-bold text-[#0F766E]">
              {isItemUnavailable ? 'غير متوفر' : item.category}
            </span>
            <button
              onClick={onClose}
              aria-label="إغلاق"
              className="w-8 h-8 rounded-full bg-[#F5F4F0] text-[#111315] flex items-center justify-center hover:bg-[#ECEAE4] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="overflow-y-auto p-5 flex-1 space-y-4">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display font-extrabold text-xl text-[#111315]">{item.name}</h3>
              {!hasSizeGroups && (
                <div className="text-base font-bold text-[#B85A14] tabular-nums shrink-0">
                  {formatEgp(item.basePrice)}
                </div>
              )}
            </div>
            {item.description && (
              <p className="text-xs leading-relaxed text-[#5B5E63] mt-1">{item.description}</p>
            )}
          </div>

          {item.customizationGroups.map((grp) => {
            const sizeGrp = isSizeGroup(grp);
            const addonGrp = isAddonGroup(grp);
            const isQtyGroup = sizeGrp || addonGrp;

            return (
              <div key={grp.id} className="pt-3.5 border-t border-[#ECEAE4] space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-display font-bold text-sm text-[#111315]">{grp.name}</h4>
                  <span className={`text-[11px] font-semibold ${grp.required ? 'text-[#B85A14]' : 'text-[#5B5E63]'}`}>
                    {grp.required ? 'مطلوب' : 'اختياري'}
                    {sizeGrp ? ' · يمكنك اختيار أكثر من حجم' : addonGrp ? ' · كميات متعددة' : ''}
                  </span>
                </div>

                <div className="divide-y divide-[#F2F1EC]">
                  {grp.options.map((opt) => {
                    const q = qtyByOption[opt.id] || 0;
                    const displayPrice = sizeGrp
                      ? Math.max(0, Math.round((item.basePrice + opt.priceDelta) * 100) / 100)
                      : opt.priceDelta;

                    if (isQtyGroup) {
                      return (
                        <div
                          key={opt.id}
                          className={`py-2.5 flex items-center justify-between gap-3 rounded-lg px-2 transition-colors ${
                            q > 0 ? 'bg-[#FFFBF5]' : ''
                          } ${!opt.isAvailable ? 'opacity-45' : ''}`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#111315]">{opt.name}</div>
                            <div className="text-xs text-[#5B5E63] tabular-nums">
                              {sizeGrp
                                ? formatEgp(displayPrice)
                                : displayPrice === 0
                                  ? 'مجاني'
                                  : `+ ${formatEgp(displayPrice)}`}
                              {q > 1 && displayPrice > 0 && (
                                <span className="text-[#B85A14] font-bold mr-1.5">
                                  ({formatEgp(displayPrice * q)})
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={!opt.isAvailable || q <= 0}
                              onClick={() => setOptionQty(opt.id, q - 1)}
                              className="w-8 h-8 rounded-lg border border-[#DBD8D0] bg-white flex items-center justify-center hover:border-[#B85A14] disabled:opacity-35 cursor-pointer"
                              aria-label={`تقليل ${opt.name}`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center text-sm font-bold tabular-nums text-[#111315]">
                              {q}
                            </span>
                            <button
                              type="button"
                              disabled={!opt.isAvailable}
                              onClick={() => setOptionQty(opt.id, q + 1)}
                              className="w-8 h-8 rounded-lg bg-[#111315] text-white flex items-center justify-center hover:bg-[#B85A14] disabled:opacity-35 cursor-pointer"
                              aria-label={`زيادة ${opt.name}`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    }

                    const active = q > 0;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!opt.isAvailable}
                        onClick={() => selectSingleOption(grp, opt.id)}
                        className="w-full py-2.5 flex items-center justify-between gap-3 text-right hover:bg-[#FAFAF8] rounded-lg px-2 transition-colors disabled:opacity-45 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`w-5 h-5 flex items-center justify-center border rounded-full transition-colors ${
                              active
                                ? 'bg-[#B85A14] border-[#B85A14] text-white'
                                : 'border-[#C9C5BB] bg-white'
                            }`}
                          >
                            {active && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <span className="text-sm font-medium text-[#111315]">{opt.name}</span>
                        </div>
                        <span className="text-xs text-[#5B5E63] tabular-nums whitespace-nowrap">
                          {opt.priceDelta === 0 ? 'مشمول' : `+ ${formatEgp(opt.priceDelta)}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="pt-3.5 border-t border-[#ECEAE4]">
            <label className="block font-display font-bold text-xs text-[#111315] mb-1.5">
              ملاحظات للمطبخ (اختياري)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="مثال: بدون بصل..."
              className="w-full rounded-xl border border-[#DBD8D0] bg-[#FAFAF8] px-3 py-2 text-xs resize-none focus:border-[#B85A14] focus:bg-white"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] text-[#B91C1C] px-3.5 py-2 text-xs font-semibold">
              {error}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#ECEAE4] bg-white flex items-center gap-3 shrink-0">
          {!computed.hasIndependentSizes && (
            <div className="flex items-center gap-1.5 border border-[#DBD8D0] rounded-xl px-1 py-1 bg-[#FAFAF8]">
              <button
                type="button"
                onClick={() => setBaseQuantity((q) => Math.max(1, q - 1))}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white cursor-pointer"
                aria-label="تقليل الكمية"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-7 text-center text-sm font-bold tabular-nums">{baseQuantity}</span>
              <button
                type="button"
                onClick={() => setBaseQuantity((q) => q + 1)}
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white cursor-pointer"
                aria-label="زيادة الكمية"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={isItemUnavailable || computed.lineTotal <= 0}
            onClick={handleConfirm}
            className="flex-1 h-11 rounded-xl bg-[#111315] hover:bg-[#B85A14] disabled:bg-[#B91C1C]/70 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-between px-4 transition-colors cursor-pointer"
          >
            <span>
              {isItemUnavailable
                ? 'غير متوفر'
                : computed.hasIndependentSizes
                  ? `إضافة (${computed.effectiveQty} قطعة) إلى السلة`
                  : 'إضافة إلى السلة'}
            </span>
            <span className="tabular-nums font-bold">{formatEgp(computed.lineTotal)}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
