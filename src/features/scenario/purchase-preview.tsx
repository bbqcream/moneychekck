import { useState } from "react";
import { formatBalance, type Timeline } from "@/lib/calc/balance";
import { formatRange } from "@/lib/calc/money";
import { previewPostponedPurchases } from "@/lib/calc/monthly-overview";
import { priorityLabels } from "./labels";

export function PurchasePreview({ timeline, month }: { timeline: Timeline; month: string }) {
  const [postponed, setPostponed] = useState<Set<string>>(() => new Set());
  const { purchases, kept, balance } = previewPostponedPurchases(timeline, month, postponed);
  if (!purchases.length || !balance) return null;
  const selected = purchases.some(({ item }) => postponed.has(item.id));

  return (
    <details className="panel purchase-preview mt-4">
      <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-3 font-bold">
        <span>구매 미리보기</span><span className="text-sm font-medium text-muted">구매를 미루면?</span>
      </summary>
      <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <fieldset className="min-w-0">
          <legend className="mb-1 text-sm text-muted">이번 달에 미룰 지출을 선택하세요.</legend>
          {purchases.map(({ item, amount }) => (
            <label key={item.id} className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line py-2 last:border-0">
              <input className="size-4 shrink-0 accent-brand" type="checkbox" checked={postponed.has(item.id)} onChange={({ target }) => {
                const checked = target.checked;
                setPostponed((previous) => {
                  const next = new Set(previous);
                  if (checked) next.add(item.id);
                  else next.delete(item.id);
                  return next;
                });
              }} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                <span className="font-semibold">{item.label}</span>
                {item.priority && <span className="ml-2 text-xs text-muted">{priorityLabels[item.priority]}</span>}
              </span>
              <span className="text-right text-sm tabular-nums">{formatRange(amount)}만원</span>
            </label>
          ))}
        </fieldset>
        <div className="self-start rounded-xl bg-brand-soft p-4" aria-live="polite">
          <p className="text-sm font-medium text-muted">미리보기 월말 잔액</p>
          <p className={`mt-1 text-xl font-bold tabular-nums ${balance.worst < 0n ? "text-danger" : "text-brand"}`}>{formatBalance(balance)}만원</p>
          {balance.worst < 0n && <p className="mt-1 text-xs font-semibold text-danger">모자람</p>}
          {selected && <p className="mt-2 text-sm">이번 달에 {formatRange(kept)}만원 더 남아요.</p>}
          <p className="mt-2 text-xs text-muted">선택은 미리보기에만 적용돼요.</p>
        </div>
      </div>
    </details>
  );
}
