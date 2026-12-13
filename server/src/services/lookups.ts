/** Storage lookups shared by several services. No business rules here. */
import {
  type Baseline,
  type BaselineDefinition,
  type Track,
  type WorkingCalendar,
  planCalendar,
} from "@planning/shared";
import { RuleViolationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { mustGet } from "./support.js";

/** The calendar a plan is scheduled with (its project's, with the plan's own working days). */
export async function calendarOf(
  storage: StorageAdapter,
  planId: string,
): Promise<WorkingCalendar> {
  const plan = await mustGet(storage, "plan", planId);
  return planCalendar((await mustGet(storage, "project", plan.projectId)).calendar, plan);
}

export async function findTrackBaseline(
  storage: StorageAdapter,
  planId: string,
  track: Exclude<Track, "ESTIMATED">,
): Promise<Baseline | null> {
  // By plan only: references and approvals can involve plans of other projects.
  const [baseline] = await storage.query("baseline", { planId, kind: "TRACK", track });
  return baseline ?? null;
}

export async function getDefinition(
  storage: StorageAdapter,
  projectId: string,
  track: Track,
): Promise<BaselineDefinition> {
  const [def] = await storage.query("baselineDefinition", { projectId, track });
  if (!def) throw new RuleViolationError(`No baseline definition for track ${track}`);
  return def;
}
