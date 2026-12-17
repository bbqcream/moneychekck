import { calculateTimeline } from "@/lib/calc/balance";
import { isCommuteFare, isMonth, isSalaryPeriod } from "@/lib/calc/monthly";
import { calculateHourlySalary, parseCalendarDate } from "@/lib/calc/work-pay";
import type { CurrentBalance, PlanData } from "@/types/plan-data";
import { isSpendingPriority, itemKinds, type Item, type MonthlyExpenseRate, type MonthlyRate, type MonthlyRule, type MonthlySalary, type MonthlySaving, type MonthlySavingRate, type PayEvent, type RangeAmount, type Scenario } from "@/types/scenario";

const storageKey = "payplan:v1";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim());
const isUnsignedInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function isAmount(value: unknown): value is RangeAmount {
  return isRecord(value) && isUnsignedInteger(value.min) && isUnsignedInteger(value.max) && value.min <= value.max;
}

function isEvent(value: unknown): value is PayEvent {
  return isRecord(value) && isText(value.id) && isText(value.label) && isAmount(value.amount) &&
    (value.date === null || (typeof value.date === "string" && parseCalendarDate(value.date) !== null)) &&
    (value.plannedMonth === undefined || (typeof value.plannedMonth === "string" && isMonth(value.plannedMonth))) &&
    (value.certainty === "confirmed" || value.certainty === "uncertain") &&
    (value.note === undefined || typeof value.note === "string");
}

function isItem(value: unknown): value is Item {
  if (!isRecord(value) || !isText(value.id) || !isText(value.label) || !isAmount(value.amount) ||
    !itemKinds.some((kind) => kind === value.kind) || !isText(value.afterEventId) ||
    !isUnsignedInteger(value.order) || (value.note !== undefined && typeof value.note !== "string") ||
    (value.actualWon !== undefined && (value.kind !== "expense" || !isUnsignedInteger(value.actualWon))) ||
    (value.priority !== undefined && !isSpendingPriority(value.priority))) return false;
  const repeat = value.repetition;
  return repeat === undefined || (isRecord(repeat) && (repeat.unit === "daily" || repeat.unit === "monthly") &&
    isUnsignedInteger(repeat.count) && repeat.count > 0);
}

function hasUniqueIds(values: { id: string }[]) {
  return new Set(values.map(({ id }) => id)).size === values.length;
}

function isMonthlyRate(value: unknown): value is MonthlyRate {
  return isRecord(value) && value.salaryPercent === undefined && value.salaryAmountWon === undefined && value.commute === undefined && typeof value.startMonth === "string" && isMonth(value.startMonth) && isAmount(value.amount);
}

function hasMonthlyRates<T extends { startMonth: string }>(value: unknown, isRate: (rate: unknown) => rate is T) {
  return isRecord(value) && isText(value.id) && isText(value.label) && Array.isArray(value.rates) &&
    (value.priority === undefined || isSpendingPriority(value.priority)) &&
    value.rates.length > 0 && value.rates.every(isRate) &&
    new Set(value.rates.map(({ startMonth }) => startMonth)).size === value.rates.length;
}

function isMonthlyRule(value: unknown): value is MonthlyRule {
  return hasMonthlyRates(value, (rate): rate is MonthlyExpenseRate => {
    if (isMonthlyRate(rate)) return true;
    if (!isRecord(rate) || typeof rate.startMonth !== "string" || !isMonth(rate.startMonth) || rate.amount !== undefined || rate.salaryPercent !== undefined) return false;
    const fare = rate.commute;
    return isRecord(fare) && typeof fare.oneWayWon === "number" && typeof fare.extraWon === "number" &&
      (fare.days === undefined || typeof fare.days === "number") && isCommuteFare({ oneWayWon: fare.oneWayWon, extraWon: fare.extraWon, days: fare.days });
  });
}

function isMonthlySavingRate(value: unknown): value is MonthlySavingRate {
  return isMonthlyRate(value) || (isRecord(value) && value.amount === undefined && value.commute === undefined &&
    typeof value.startMonth === "string" && isMonth(value.startMonth) &&
    ((isUnsignedInteger(value.salaryPercent) && value.salaryPercent <= 100 && value.salaryAmountWon === undefined) ||
      (isUnsignedInteger(value.salaryAmountWon) && value.salaryPercent === undefined)));
}

function isMonthlySaving(value: unknown): value is MonthlySaving {
  if (!isRecord(value)) return false;
  const allocation = value.allocation;
  return hasMonthlyRates(value, isMonthlySavingRate) && isRecord(allocation) && isUnsignedInteger(allocation.savingsPercent) && allocation.savingsPercent <= 100 &&
    isText(allocation.savingsLabel) && isText(allocation.investmentLabel);
}

function isMonthlySalary(value: unknown): value is MonthlySalary {
  if (!(isRecord(value) && isText(value.label) && isUnsignedInteger(value.amount) && value.amount > 0 &&
    isUnsignedInteger(value.day) && value.day >= 1 && value.day <= 31 &&
    typeof value.startMonth === "string" && typeof value.endMonth === "string" &&
    isSalaryPeriod(value.startMonth, value.endMonth))) return false;
  const hourly = value.hourly;
  if (hourly === undefined) return true;
  if (!isRecord(hourly) || !isUnsignedInteger(hourly.hourHundredths) || !isUnsignedInteger(hourly.hourlyWon)) return false;
  const { hourHundredths, hourlyWon, schedule } = hourly;
  if (schedule === "manual") {
    return isUnsignedInteger(hourly.days) &&
      calculateHourlySalary({ schedule, days: hourly.days, hourHundredths, hourlyWon }, value.startMonth)?.amount === value.amount;
  }
  return (schedule === "current-month" || schedule === "previous-month") &&
    calculateHourlySalary({ schedule, hourHundredths, hourlyWon }, value.startMonth) !== null;
}

function isScenario(value: unknown): value is Scenario {
  if (!isRecord(value) || typeof value.id !== "string" || !/^[a-z\d_-]+$/i.test(value.id) || !isText(value.name) ||
    !isText(value.createdAt) || !Number.isFinite(Date.parse(value.createdAt)) ||
    !isText(value.updatedAt) || !Number.isFinite(Date.parse(value.updatedAt)) ||
    !Array.isArray(value.events) || !value.events.every(isEvent) ||
    !Array.isArray(value.items) || !value.items.every(isItem)) return false;
  if (value.taxMode !== "none" && value.taxMode !== "withholding-3.3" && value.taxMode !== "custom") return false;
  const rate = value.customTaxBasisPoints;
  if (rate !== undefined && (!isUnsignedInteger(rate) || rate > 10000)) return false;
  if (value.taxMode === "custom" && rate === undefined) return false;
  const scope = value.monthScope;
  if (scope !== undefined && scope !== "base" && (typeof scope !== "string" || !isMonth(scope))) return false;
  const expenses = value.monthlyExpenses;
  if (expenses !== undefined &&
    (!Array.isArray(expenses) || !expenses.every(isMonthlyRule) || !hasUniqueIds(expenses))) return false;
  const savings = value.monthlySavings;
  if (savings !== undefined &&
    (!Array.isArray(savings) || !savings.every(isMonthlySaving) || !hasUniqueIds(savings))) return false;
  return (value.monthlySalary === undefined || isMonthlySalary(value.monthlySalary)) && hasUniqueIds(value.items);
}

function isCurrentBalance(value: unknown): value is CurrentBalance {
  return isRecord(value) && isUnsignedInteger(value.amount) &&
    typeof value.recordedAt === "string" && Number.isFinite(Date.parse(value.recordedAt));
}

export const planDocument = (data: PlanData) => ({ version: 1, ...data });
export const serializePlanData = (data: PlanData) => JSON.stringify(planDocument(data), null, 2);

export function validateBalances(scenario: Scenario) {
  const { groups } = calculateTimeline(scenario);
  const eventIds = new Set(groups.map(({ event }) => event.id));
  if (eventIds.size !== groups.length) throw new RangeError("중복된 입금이 있어요.");
  if (scenario.items.some(({ afterEventId }) => !eventIds.has(afterEventId))) {
    throw new RangeError("연결된 항목이 있는 입금이 있어요. 해당 항목을 먼저 삭제해 주세요.");
  }
  calculateTimeline(scenario, "confirmed");
}

export function decodePlanData(value: unknown): PlanData {
  if (!isRecord(value) || !Array.isArray(value.scenarios) ||
    !value.scenarios.every(isScenario) || !hasUniqueIds(value.scenarios) ||
    (value.currentBalance !== undefined && !isCurrentBalance(value.currentBalance))) throw new Error("Invalid plan data");
  value.scenarios.forEach(validateBalances);
  return { scenarios: value.scenarios, currentBalance: value.currentBalance };
}

export function decodePlanDocument(value: unknown): PlanData {
  if (!isRecord(value) || value.version !== 1) throw new Error("Invalid plan version");
  return decodePlanData(value);
}

export const parsePlanDocument = (text: string): PlanData => decodePlanDocument(JSON.parse(text));

export function loadPlanData(): PlanData {
  const stored = localStorage.getItem(storageKey);
  return stored === null ? { scenarios: [] } : parsePlanDocument(stored);
}

export function savePlanData(data: PlanData) {
  localStorage.setItem(storageKey, serializePlanData(data));
}

export function clearPlans() {
  localStorage.removeItem(storageKey);
}
