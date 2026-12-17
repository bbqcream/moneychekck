import { describe, expect, it, vi } from "vitest";
import { calculateTimeline } from "@/lib/calc/balance";
import { parsePlanDocument, serializePlanData } from "@/lib/storage/local";
import { createPlanSync, type CloudConnection, type Draft, type Snapshot } from "@/lib/storage/plan-sync";
import { accountConnection } from "@/lib/storage/supabase";
import { createPlansStore } from "@/store/plans";
import { paycheck } from "./fixtures/paycheck";

function testCloud(initial: Snapshot) {
  let remote = initial;
  let disconnected = false;
  let loseReply = false;
  return {
    remote: () => remote,
    offline: (value: boolean) => { disconnected = value; },
    loseNextReply: () => { loseReply = true; },
    device: () => {
      let draft: Draft | undefined;
      const connection: CloudConnection = {
        readDraft: () => draft,
        writeDraft: (next) => { draft = next; },
        transport: {
          read: async () => {
            if (disconnected) throw new Error("offline");
            return remote;
          },
          write: async (revision, mutationId, data) => {
            if (disconnected) throw new Error("offline");
            if (remote.revision !== revision) return false;
            remote = { revision: revision + 1, mutationId, data };
            if (loseReply) {
              loseReply = false;
              throw new Error("interrupted response");
            }
            return true;
          },
        },
      };
      return { connection, draft: () => draft };
    },
  };
}

describe("계획 백업", () => {
  it("구매확정 금액을 저장하고 잘못된 금액은 거절한다", () => {
    const scenario = { ...paycheck, items: [{ ...paycheck.items[1], actualWon: 123456 }] };
    expect(parsePlanDocument(serializePlanData({ scenarios: [scenario] })).scenarios[0].items[0].actualWon).toBe(123456);
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [{ ...scenario, items: [{ ...scenario.items[0], actualWon: -1 }] }] }))).toThrow();
  });
  const currentBalance = { amount: 123456, recordedAt: "2026-11-20T00:00:00.000Z" };

  it("교통비 계산 설정을 기존 고정 금액과 함께 백업한다", () => {
    const scenario = { ...paycheck, monthlyExpenses: [{ id: "commute", label: "교통비", rates: [
      { startMonth: "2026-11", amount: { min: 40000, max: 40000 } },
      { startMonth: "2027-01", commute: { oneWayWon: 1500, extraWon: 15000 } },
    ] }] };
    expect(parsePlanDocument(serializePlanData({ scenarios: [scenario] })).scenarios).toEqual([scenario]);
    const invalid = { ...scenario, monthlyExpenses: [{ ...scenario.monthlyExpenses[0], rates: [{ startMonth: "2027-01", commute: { oneWayWon: -1500, extraWon: 15000 } }] }] };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [invalid] }))).toThrow();
  });

  it("고정저축의 고정액과 월급 비율을 함께 저장하고 잘못된 비율을 거절한다", () => {
    const rule = {
      id: "savings", label: "저축", allocation: { savingsPercent: 100, savingsLabel: "비상금", investmentLabel: "투자" },
      rates: [{ startMonth: "2026-11", amount: { min: 50000, max: 50000 } }, { startMonth: "2026-12", salaryPercent: 20 }, { startMonth: "2027-01", salaryAmountWon: 300000 }],
    };
    const scenario = { ...paycheck, monthlySavings: [rule] };
    expect(parsePlanDocument(serializePlanData({ scenarios: [scenario] })).scenarios).toEqual([scenario]);
    const invalid = { ...scenario, monthlySavings: [{ ...rule, rates: [{ startMonth: "2026-12", salaryPercent: 101 }] }] };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [invalid] }))).toThrow();
    const invalidAmount = { ...scenario, monthlySavings: [{ ...rule, rates: [{ startMonth: "2027-01", salaryAmountWon: -1 }] }] };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [invalidAmount] }))).toThrow();
  });

  it("시급 월급의 계산 조건을 보관하고 저장 금액과 계산 결과가 다른 백업을 거절한다", () => {
    const monthlySalary = {
      label: "월급", amount: 960000, day: 10, startMonth: "2026-12", endMonth: "2027-01",
      hourly: { schedule: "manual" as const, days: 16, hourHundredths: 600, hourlyWon: 10000 },
    };
    const plan = { ...paycheck, events: [], items: [], monthlySalary };
    const decoded = parsePlanDocument(serializePlanData({ scenarios: [plan] })).scenarios[0];
    expect(decoded.monthlySalary).toEqual(monthlySalary);
    expect(calculateTimeline(decoded).groups.map(({ amount }) => amount.min)).toEqual([960000, 960000]);
    const mismatch = { ...plan, monthlySalary: { ...monthlySalary, amount: 960001 } };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [mismatch] }))).toThrow();
  });

  it("고정 월급 설정과 연결 항목을 백업하고 잘못된 기간과 지급일을 거절한다", () => {
    const monthlySalary = { label: "월급", amount: 960000, day: 10, startMonth: "2026-12", endMonth: "2027-01" };
    const plan = { ...paycheck, events: [], items: [], monthlySalary };
    const [first, second] = calculateTimeline(plan).groups;
    const withItem = { ...plan, items: [{ ...paycheck.items[0], afterEventId: second.event.id }] };
    expect(parsePlanDocument(serializePlanData({ scenarios: [withItem] })).scenarios).toEqual([withItem]);
    for (const invalid of [{ day: 32 }, { startMonth: "2027-02" }, { amount: 100.5 }, { endMonth: "9999-12" }]) {
      const scenario = { ...plan, monthlySalary: { ...monthlySalary, ...invalid } };
      expect(() => parsePlanDocument(serializePlanData({ scenarios: [scenario] }))).toThrow();
    }
    const shortened = { ...withItem, monthlySalary: { ...monthlySalary, endMonth: "2026-12" } };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [shortened] }))).toThrow();
    const duplicate = { ...plan, events: [first.event] };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [duplicate] }))).toThrow();
  });

  it("입금 메모, 월 고정지출과 고정저축, 우선순위와 현재 잔고를 한 번에 가져온다", () => {
    const plan = {
      ...paycheck,
      events: [{ ...paycheck.events[0], note: "12월 예정" }],
      items: [{ ...paycheck.items[0], priority: "P1" as const }],
      monthlyExpenses: [{
        id: "transport", label: "교통비", priority: "P2" as const,
        rates: [{ startMonth: "2027-01", amount: { min: 60000, max: 60000 } }],
      }],
      monthlySavings: [{
        id: "savings", label: "월 적립",
        allocation: { savingsPercent: 80, savingsLabel: "비상금", investmentLabel: "장기 투자" },
        rates: [{ startMonth: "2027-01", amount: { min: 100000, max: 100000 } }],
      }],
    };
    const data = { scenarios: [plan], currentBalance };
    expect(parsePlanDocument(serializePlanData(data))).toEqual(data);
    const invalid = { ...plan, monthlySavings: [{
      ...plan.monthlySavings[0], allocation: { ...plan.monthlySavings[0].allocation, savingsPercent: 101 },
    }] };
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [invalid] }))).toThrow();
  });

  it("기존 백업을 읽고, 중복 시나리오와 잘못된 우선순위나 잔고는 거절한다", () => {
    expect(parsePlanDocument(serializePlanData({ scenarios: [paycheck] })).scenarios).toEqual([paycheck]);
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [paycheck, paycheck] }))).toThrow();
    expect(() => parsePlanDocument('{"version":2,"scenarios":[]}')).toThrow();
    const invalid = { ...paycheck, items: [{ ...paycheck.items[0], priority: "P4" }] };
    expect(() => parsePlanDocument(JSON.stringify({ version: 1, scenarios: [invalid] }))).toThrow();
    expect(() => parsePlanDocument(serializePlanData({ scenarios: [], currentBalance: { ...currentBalance, amount: 4.5 } }))).toThrow();
  });

  it("여러 계획을 추가하면서 이미 저장된 잔고와 시나리오를 유지한다", () => {
    vi.stubGlobal("localStorage", { setItem: vi.fn() });
    try {
      const store = createPlansStore();
      store.getState().importData({ scenarios: [paycheck], currentBalance });
      const added = { ...paycheck, id: "new" };
      const result = store.getState().importData({
        scenarios: [{ ...paycheck, name: "겹치는 계획" }, added],
        currentBalance: { ...currentBalance, amount: 5000 },
      });
      expect(result).toEqual({ added: 1, skipped: 1, balanceAdded: false });
      expect(store.getState().data).toEqual({ scenarios: [added, paycheck], currentBalance });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("계정 동기화", () => {
  const initial = { revision: 1, mutationId: "original", data: { scenarios: [paycheck] } };

  it("기존 버전의 동기화 대기 변경을 복구한다", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => JSON.stringify({
        revision: 1, mutationId: "original", pendingId: "pending", attemptedId: null, plans: [paycheck],
      }),
    });
    try {
      expect(accountConnection("test-account").readDraft()).toMatchObject({
        pendingId: "pending", data: { scenarios: [paycheck] },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("다른 기기가 저장한 버전을 읽고, 오래된 편집을 덮어쓰지 않는다", async () => {
    const cloud = testCloud(initial);
    const first = cloud.device();
    const second = cloud.device();
    const firstSync = createPlanSync(first.connection, () => {});
    let phase = "";
    const secondSync = createPlanSync(second.connection, (state) => { phase = state.phase; });
    await Promise.all([firstSync.start(), secondSync.start()]);
    const currentBalance = { amount: 0, recordedAt: "2026-11-20T00:00:00.000Z" };
    firstSync.stage({ scenarios: [{ ...paycheck, name: "폰" }], currentBalance });
    await firstSync.refresh();
    secondSync.stage({ scenarios: [{ ...paycheck, name: "PC" }] });
    await secondSync.refresh();
    expect(phase).toBe("conflict");
    expect(cloud.remote().data.scenarios[0].name).toBe("폰");
    expect(second.draft()?.data.scenarios[0].name).toBe("PC");
    await secondSync.discardAndRefresh();
    expect(second.draft()?.data.scenarios[0].name).toBe("폰");
    expect(second.draft()?.data.currentBalance).toEqual(currentBalance);
  });

  it("연결이 끊긴 변경을 같은 탭에서 다시 불러와 동기화한다", async () => {
    const cloud = testCloud(initial);
    const device = cloud.device();
    const sync = createPlanSync(device.connection, () => {});
    await sync.start();
    cloud.offline(true);
    sync.stage({ scenarios: [{ ...paycheck, name: "오프라인 변경" }] });
    await sync.refresh();
    expect(device.draft()?.pendingId).toBeTruthy();
    cloud.offline(false);
    await createPlanSync(device.connection, () => {}).start();
    expect(cloud.remote().data.scenarios[0].name).toBe("오프라인 변경");
    expect(device.draft()?.pendingId).toBeNull();
  });

  it("쓰기 응답을 잃어도 이미 저장된 같은 변경을 다시 적용하지 않는다", async () => {
    const cloud = testCloud(initial);
    const device = cloud.device();
    const sync = createPlanSync(device.connection, () => {});
    await sync.start();
    cloud.loseNextReply();
    sync.stage({ scenarios: [{ ...paycheck, name: "응답이 유실된 변경" }] });
    await sync.refresh();
    expect(cloud.remote().revision).toBe(2);
    expect(device.draft()?.pendingId).toBeNull();
  });
});
