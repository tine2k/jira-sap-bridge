import {
  comparisonFromEntries,
  openMonthSession,
  readMonthEntries,
  type PlannedTotals,
  type SapCompareDependencies,
  type SapComparison,
  type SapMonthSession,
} from "./sap-compare.ts";
import {
  applyPlan,
  reconcileMonth,
  submitTargets,
  unsubmittedTargets,
  type ApplyPlan,
  type ApplyResult,
  type Reconciliation,
  type SubmitResult,
  type SubmitTarget,
} from "./apply.ts";
import { assignmentOf, type Assignment } from "../sap/entry.ts";
import type { WorkListItem } from "../sap/client.ts";
import type { Env } from "../config.ts";
import type { MonthRange } from "./month.ts";

/** One task the import can be booked against. */
export interface AssignmentCandidate {
  assignment: Assignment;
  label: string;
}

/** One authenticated month read, reused for the apply and reconciliation. */
export interface MonthSap {
  comparison: SapComparison;
  /** Missing when the month and the lookback hold no entry. */
  employeeId?: string;
  assignments: AssignmentCandidate[];
  /** Status-10 entries read before this run. */
  unsubmittedBefore: SubmitTarget[];
  apply(plan: ApplyPlan, assignment: Assignment): Promise<ApplyResult>;
  submit(targets: ReadonlyArray<SubmitTarget>): Promise<SubmitResult>;
  reconcile(): Promise<Reconciliation>;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Turns a work-list row into the prompt label and the accounting fields. */
export function toAssignmentCandidate(item: WorkListItem): AssignmentCandidate {
  const parts = [item.TaskGroupTitle, item.Attribute1, item.Attribute2]
    .map(textOf)
    .filter((part): part is string => part !== undefined);
  const workListId = textOf(item.WorkListID);

  return {
    assignment: assignmentOf(item.TimeEntryDataFields),
    label: parts.length > 0 ? parts.join(" \u00B7 ") : `Task ${workListId ?? ""}`.trim(),
  };
}

/**
 * Authenticates once, reads the selected month, and resolves the employee's
 * task list. The same session is reused for writing and verifying.
 */
export async function openMonthSap(
  range: MonthRange,
  planned: PlannedTotals,
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<MonthSap> {
  const opened = await openMonthSession(env, deps);
  const { byDate, employeeId } = await readMonthEntries(opened, range, deps);
  const session: SapMonthSession = { ...opened, employeeId };

  const items =
    employeeId === ""
      ? []
      : await (deps.readWorkList ?? ((client, pernr) => client.readWorkList(pernr)))(
          session.client,
          employeeId,
        );

  return {
    comparison: comparisonFromEntries(byDate, planned),
    employeeId: employeeId === "" ? undefined : employeeId,
    assignments: items.map(toAssignmentCandidate),
    unsubmittedBefore: unsubmittedTargets(byDate),
    apply: (plan, assignment) => applyPlan(session, plan, assignment),
    submit: (targets) => submitTargets(session, targets),
    reconcile: () => reconcileMonth(session, range, planned, deps),
  };
}
