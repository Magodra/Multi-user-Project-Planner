import type { PlanView } from "@planning/shared";

/** Names of predecessors linked in another plan (e.g. the owner's own dependencies); read-only here. */
export function otherPlanPredecessors(view: PlanView, itemId: string): string[] {
  const names = new Map([
    ...view.items.map((t) => [t.id, t.name] as const),
    ...view.references.map((r) => [r.item.id, r.item.name] as const),
  ]);
  return view.dependencies
    .filter((d) => d.toItemId === itemId && d.planId !== view.plan.id)
    .map((d) => names.get(d.fromItemId) ?? "")
    .filter(Boolean);
}
