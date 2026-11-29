import { useState, type FormEvent } from "react";
import { Dialog } from "@/components/dialog";
import { RangeFields } from "@/components/range-fields";
import { FormActions } from "@/components/form-actions";
import { parseManwon, parseRange, parseScaled, toManwonInput } from "@/lib/calc/money";
import { createId } from "@/lib/create-id";
import { isSpendingPriority, itemKinds, type Item, type Repetition } from "@/types/scenario";
import { kindLabels } from "./labels";
import { PriorityField } from "./priority-field";

type ItemInput = Omit<Item, "afterEventId" | "order">;

export function ItemDialog({ item, eventLabel, onSave, onClose }: {
  item?: Item;
  eventLabel: string;
  onSave: (item: ItemInput) => string | null;
  onClose: () => void;
}) {
  const [repeat, setRepeat] = useState<"once" | Repetition["unit"]>(item?.repetition?.unit ?? "once");
  const [kindValue, setKindValue] = useState(item?.kind ?? "expense");
  const [purchased, setPurchased] = useState(item?.actualWon !== undefined);
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const label = String(data.get("label") ?? "").trim();
    const amount = parseRange(String(data.get("min") ?? ""), String(data.get("max") ?? ""));
    const note = String(data.get("note") ?? "").trim();
    const kind = itemKinds.find((kind) => kind === data.get("kind"));
    const actualWon = purchased && kind === "expense" ? parseManwon(String(data.get("actualWon") ?? "")) : undefined;
    const priority = data.get("priority");
    const count = repeat === "once" ? 1 : parseScaled(String(data.get("count") ?? ""), 0);
    if (!label) return setError("항목 이름을 입력해 주세요.");
    if (!amount) return setError("0 이상의 만원 금액을 입력해 주세요. 최대는 최소 이상이어야 해요.");
    if (!kind) return setError("항목 종류를 선택해 주세요.");
    if (purchased && kind === "expense" && actualWon === null) return setError("실제 구매금액을 0 이상의 만원 금액으로 입력해 주세요.");
    if (!count) return setError("반복 횟수를 1 이상의 정수로 입력해 주세요.");
    const issue = onSave({
      id: item?.id ?? createId(),
      kind,
      priority: isSpendingPriority(priority) ? priority : undefined,
      label,
      note: note || undefined,
      amount,
      actualWon: actualWon ?? undefined,
      repetition: repeat === "once" ? undefined : { unit: repeat, count },
    });
    if (issue) setError(issue);
    else onClose();
  }
  return (
    <Dialog title={item ? "항목 수정" : "항목 추가"} onClose={onClose}>
      <p className="muted dialog-context">{eventLabel} 입금 후</p>
      <form className="form-stack" onSubmit={submit}>
        <div className="form-grid form-grid-wide">
          <label className="field">
            항목 이름
            <input name="label" defaultValue={item?.label} placeholder="예: 중고 마이크" maxLength={120} required />
          </label>
          <label className="field">
            종류
            <select name="kind" value={kindValue} onChange={(event) => setKindValue(event.target.value as Item["kind"])}>
              {itemKinds.map((kind) => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}
            </select>
          </label>
        </div>
        <div className="form-grid">
          <label className="field">
            반복
            <select value={repeat} onChange={(event) => {
              const value = event.target.value;
              setRepeat(value === "daily" || value === "monthly" ? value : "once");
            }}>
              <option value="once">한 번</option>
              <option value="daily">매일</option>
              <option value="monthly">매달</option>
            </select>
          </label>
          {repeat !== "once" && (
            <label className="field">
              {repeat === "daily" ? "일수" : "개월 수"}
              <input name="count" inputMode="numeric" defaultValue={item?.repetition?.count ?? 1} required />
            </label>
          )}
        </div>
        <PriorityField value={item?.priority} />
        <RangeFields amount={item?.amount} label={repeat === "daily" ? "하루 금액" : repeat === "monthly" ? "한 달 금액" : "금액"} />
        {kindValue === "expense" && <>
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" checked={purchased} onChange={(event) => setPurchased(event.target.checked)} />
            구매확정
          </label>
          {purchased && <label className="field">
            실제 구매금액 (만원)
            <input name="actualWon" inputMode="decimal" placeholder="예: 6.1234" defaultValue={item?.actualWon === undefined ? "" : toManwonInput(item.actualWon)} required />
          </label>}
        </>}
        <label className="field">
          메모 <span className="optional">선택</span>
          <textarea name="note" rows={2} defaultValue={item?.note} maxLength={500} />
        </label>
        <FormActions error={error} label={item ? "항목 저장" : "항목 추가"} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
