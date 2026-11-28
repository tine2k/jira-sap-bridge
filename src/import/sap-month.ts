import {
  comparisonFromEntries,
  openMonthSession,
  readMonthEntries,
  type PlannedTotals,
  type SapCompareDependencies,
  type SapComparison,
} from "./sap-compare.ts";
import {
  applyPlan,
  reconcileMonth,
  type ApplyPlan,
  type ApplyResult,
  type Reconciliation,
} from "./apply.ts";
import type { Env } from "../config.ts";
import type { MonthRange } from "./month.ts";

/** One authenticated month read, reused for the apply and reconciliation. */
export interface MonthSap {
  comparison: SapComparison;
  apply(plan: ApplyPlan): Promise<ApplyResult>;
  reconcile(): Promise<Reconciliation>;
}

/**
 * Authenticates once, reads the selected month, and returns the same session
 * for writing and verifying. No second browser login or initial read.
 */
export async function openMonthSap(
  range: MonthRange,
  planned: PlannedTotals,
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<MonthSap> {
  const session = await openMonthSession(env, deps);
  const comparison = comparisonFromEntries(
    await readMonthEntries(session, range, deps),
    planned,
  );

  return {
    comparison,
    apply: (plan) => applyPlan(session, plan),
    reconcile: () => reconcileMonth(session, range, planned, deps),
  };
}
