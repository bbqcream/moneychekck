import { BalanceText } from "@/components/balance-text";
import type { Timeline } from "@/lib/calc/balance";
import { formatRange } from "@/lib/calc/money";
import { isMonth } from "@/lib/calc/monthly";
import { stepMonth, summarizeMonth } from "@/lib/calc/monthly-overview";
import type { PayEvent } from "@/types/scenario";

export function MonthlyOverview({ timeline, month, setMonth, pending }: {
  timeline?: Timeline;
  month: string;
  setMonth: (month: string) => void;
  pending: PayEvent[];
}) {
  const previous = stepMonth(month, -1);
  const next = stepMonth(month, 1);
  const totals = timeline && summarizeMonth(timeline, month);
  const metrics = totals && [
    { label: "입금", amount: totals.income, tone: "text-good" },
    { label: "지출·상환·송금", amount: totals.spending, tone: "text-ink" },
    { label: "저축·투자", amount: totals.savings, tone: "text-brand" },
  ];

  return (
    <section className="panel overflow-hidden" aria-labelledby="monthly-title">
      <div className="month-summary p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="monthly-title" className="text-2xl! sm:text-3xl!">{Number(month.slice(5))}월 가계 계획</h1>
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <button type="button" className="btn btn-secondary" aria-label="이전 달" onClick={() => setMonth(previous)} disabled={previous === month}>←</button>
            <label className="field min-w-0">
              <span className="sr-only">보고 있는 달</span>
              <input type="month" value={month} onChange={(event) => {
                if (isMonth(event.target.value)) setMonth(event.target.value);
              }} />
            </label>
            <button type="button" className="btn btn-secondary" aria-label="다음 달" onClick={() => setMonth(next)} disabled={next === month}>→</button>
          </div>
        </div>
        <div className="mt-6" aria-live="polite">
          <p className="mb-1 text-sm font-medium text-night-muted">월말 예상 잔액</p>
          {totals?.closing ? <BalanceText balance={totals.closing} large /> : <p className="text-3xl font-bold">—</p>}
          <p className="mt-2 text-sm text-night-muted">
            {totals?.count ? "이전 달 잔액과 날짜가 잡힌 입금을 반영했어요." : "이달에 날짜가 잡힌 입금이 없어요."}
          </p>
        </div>
      </div>
      {metrics && (
        <dl aria-live="polite" className="grid grid-cols-3 divide-x divide-line px-1 py-4 sm:px-3">
          {metrics.map(({ label, amount, tone }) => (
            <div className="min-w-0 px-2 sm:px-3" key={label}>
              <dt className="text-xs font-medium text-muted">{label}</dt>
              <dd className={`mt-1 text-sm font-bold tabular-nums wrap-anywhere sm:text-base ${tone}`}>{formatRange(amount)}만원</dd>
            </div>
          ))}
        </dl>
      )}
      {pending.length > 0 && (
        <div className="border-t border-line p-4 sm:px-6">
          <h3 className="mb-2 text-sm">날짜 미정 입금</h3>
          <ul className="space-y-2">
            {pending.map((event) => <li className="flex flex-wrap justify-between gap-2 text-sm" key={event.id}>
              <span className="wrap-anywhere">{event.label}</span><span className="font-semibold">{formatRange(event.amount)}만원</span>
            </li>)}
          </ul>
          <p className="meta mt-2">입금일을 정하면 해당 월의 잔액에 반영돼요.</p>
        </div>
      )}
    </section>
  );
}
