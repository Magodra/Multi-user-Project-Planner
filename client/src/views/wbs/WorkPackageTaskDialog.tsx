/**
 * "+ Task" under a work package's Connected tasks: the task dialog for a new
 * task in a plan the user picks (the last one chosen is remembered with the
 * workspace). The name is the work package's title, the task is linked to the
 * work package, and its predecessors are suggested from the work package's
 * dependencies on other work packages with tasks.
 */
import { useEffect, useMemo, useState } from "react";
import type { PlanView, UUID, WBSDependency, WBSNode, WorkPackageTask } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field } from "../../components/ui";
import { useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import { ItemDialog } from "../gantt/ItemDialog";
import { suggestedPredecessors } from "./taskFromWorkPackage";
import { message } from "./graphPanel";

export function WorkPackageTaskDialog({
  workPackage,
  elements,
  dependencies,
  onClose,
}: {
  workPackage: WBSNode;
  /** The elements shown with it (to tell work packages from summary elements). */
  elements: WBSNode[];
  dependencies: WBSDependency[];
  onClose(): void;
}) {
  const { plans } = useProject();
  const { taskPlanId, setTaskPlanId } = useWorkspaceActions();
  const [planId, setPlanId] = useState<UUID | null>(
    plans.find((p) => p.id === taskPlanId)?.id ?? plans[0]?.id ?? null,
  );
  const [view, setView] = useState<PlanView | null>(null);
  const [tasksOf, setTasksOf] = useState<Map<UUID, WorkPackageTask[]> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The tasks of the work packages it depends on (once).
  useEffect(() => {
    let live = true;
    const packages = new Set(elements.filter((e) => e.isWorkPackage).map((e) => e.id));
    const ids = [
      ...new Set(
        dependencies
          .filter((d) => d.toElementId === workPackage.id && packages.has(d.fromElementId))
          .map((d) => d.fromElementId),
      ),
    ];
    Promise.all(ids.map(async (id) => [id, (await api.wbs.tasksOfWorkPackage(id)).tasks] as const))
      .then((entries) => live && setTasksOf(new Map(entries)))
      .catch((err: unknown) => live && setError(message(err)));
    return () => {
      live = false;
    };
  }, [workPackage.id, elements, dependencies]);

  // The chosen plan.
  useEffect(() => {
    if (!planId) return;
    let live = true;
    api.plans
      .view(planId)
      .then((v) => live && setView(v))
      .catch((err: unknown) => live && setError(message(err)));
    return () => {
      live = false;
    };
  }, [planId]);

  const suggestion = useMemo(
    () =>
      view && tasksOf
        ? suggestedPredecessors(view, workPackage.id, dependencies, tasksOf)
        : { text: "", elsewhere: [] },
    [view, tasksOf, workPackage.id, dependencies],
  );

  const picker = (
    <Field label="Plan">
      <select
        name="taskPlanId"
        value={planId ?? ""}
        onChange={(e) => {
          setPlanId(e.target.value);
          setTaskPlanId(e.target.value);
        }}
      >
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </Field>
  );

  if (plans.length === 0 || !view || !tasksOf)
    return (
      <Dialog
        title="New task"
        onClose={onClose}
        footer={
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        }
      >
        {plans.length === 0 ? (
          <p className="pp-hint">The project has no plans yet.</p>
        ) : (
          <>
            {picker}
            {!error && <p className="pp-hint">Loading…</p>}
          </>
        )}
        <ErrorText error={error} />
      </Dialog>
    );

  const elsewhere = suggestion.elsewhere.map((t) => `${t.name} (${t.planName})`);
  return (
    <ItemDialog
      view={view}
      item={null}
      planPicker={picker}
      saveDisabled={view.plan.id !== planId}
      defaults={{
        name: workPackage.title,
        predecessors: suggestion.text,
        wbsWorkPackageId: workPackage.id,
        hint:
          `Linked to the work package ${workPackage.title}.` +
          (suggestion.text ? " Predecessors follow its dependencies on other work packages." : "") +
          (elsewhere.length
            ? ` Tasks of preceding work packages that are not in this plan: ${elsewhere.join(", ")}.`
            : ""),
      }}
      onClose={onClose}
    />
  );
}
