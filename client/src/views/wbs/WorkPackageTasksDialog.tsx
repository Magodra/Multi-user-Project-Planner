/**
 * "Create tasks…" on the WBS project's form, or a summary element's: a task in
 * a chosen plan for each work package of the WBS, or below the summary
 * element, made by the server in one go
 * (`ItemService.createForWorkPackages`). The plan picker remembers the last
 * plan chosen, like "+ Task" under a work package.
 */
import { useState } from "react";
import {
  GRANULARITIES,
  type Granularity,
  type UUID,
  type WBSNode,
  type WBSProject,
  type WorkPackageTasksCreated,
  fromDateInputValue,
  fromDateTimeInputValue,
  nowIso,
  startOfUnit,
  toDateInputValue,
  toDateTimeInputValue,
} from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field } from "../../components/ui";
import { useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import { message } from "./graphPanel";

export function WorkPackageTasksDialog({
  wbs,
  under,
  packages,
  withTasks,
  onCreated,
  onClose,
}: {
  wbs: WBSProject;
  /** A summary element: only the work packages below it. Null: the whole WBS. */
  under: WBSNode | null;
  /** The number of work packages it covers. */
  packages: number;
  /** How many of them already have tasks (in any plan); null while unknown. */
  withTasks: number | null;
  onCreated(result: WorkPackageTasksCreated, planName: string): void;
  onClose(): void;
}) {
  const { plans } = useProject();
  const { taskPlanId, setTaskPlanId } = useWorkspaceActions();
  const [planId, setPlanId] = useState<UUID | null>(
    plans.find((p) => p.id === taskPlanId)?.id ?? plans[0]?.id ?? null,
  );
  const [skipLinked, setSkipLinked] = useState(true);
  const [linkDependencies, setLinkDependencies] = useState(true);
  const [granularity, setGranularity] = useState<Granularity>("days");
  const [start, setStart] = useState(startOfUnit(nowIso(), "days"));
  const [duration, setDuration] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = skipLinked && withTasks !== null ? packages - withTasks : packages;
  const plan = plans.find((p) => p.id === planId);
  const create = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.wbs.createTasks(wbs.id, {
        planId: plan.id,
        summaryElementId: under?.id ?? null,
        skipLinked,
        linkDependencies,
        start,
        duration,
        granularity,
      });
      onCreated(result, plan.name);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Create tasks for work packages"
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="pp-primary"
            onClick={() => void create()}
            disabled={busy || !plan || count === 0 || !(duration >= 0)}
          >
            Create tasks
          </button>
        </>
      }
    >
      {plans.length === 0 ? (
        <p className="pp-hint">The project has no plans yet.</p>
      ) : (
        <>
          <p className="pp-hint">
            A task for each work package {under ? `below ${under.title}` : `of ${wbs.name}`}, in the
            WBS's order, named after the work package and linked to it.
          </p>
          <Field label="Plan">
            <select
              name="tasksPlanId"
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
          <label className="pp-check">
            <input
              type="checkbox"
              name="tasksSkipLinked"
              checked={skipLinked}
              onChange={(e) => setSkipLinked(e.target.checked)}
            />
            Skip work packages that already have tasks (in any plan)
          </label>
          <label className="pp-check">
            <input
              type="checkbox"
              name="tasksLinkDependencies"
              checked={linkDependencies}
              onChange={(e) => setLinkDependencies(e.target.checked)}
            />
            Link the tasks like the work packages' dependencies
          </label>
          <div className="pp-row">
            <Field label="Start">
              {granularity === "hours" ? (
                <input
                  name="tasksStart"
                  type="datetime-local"
                  value={toDateTimeInputValue(start)}
                  onChange={(e) =>
                    e.target.value && setStart(fromDateTimeInputValue(e.target.value))
                  }
                />
              ) : (
                <input
                  name="tasksStart"
                  type="date"
                  value={toDateInputValue(start)}
                  onChange={(e) => e.target.value && setStart(fromDateInputValue(e.target.value))}
                />
              )}
            </Field>
            <Field label="Duration">
              <input
                name="tasksDuration"
                type="number"
                min={0}
                step={granularity === "hours" ? 0.5 : 1}
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              />
            </Field>
            <Field label="Unit">
              <select
                name="tasksGranularity"
                value={granularity}
                onChange={(e) => setGranularity(e.target.value as Granularity)}
              >
                {GRANULARITIES.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </Field>
          </div>
          <p className="pp-hint" aria-live="polite">
            {packages === 0
              ? "There are no work packages here yet."
              : count === 0
                ? "Every work package already has a task."
                : `${count} ${count === 1 ? "task" : "tasks"} will be created` +
                  (skipLinked && withTasks ? `; ${withTasks} with tasks are skipped` : "") +
                  "." +
                  (linkDependencies
                    ? " A task with predecessors starts when its dependencies allow, not before the start."
                    : " Every task starts at the start.")}
          </p>
        </>
      )}
      <ErrorText error={error} />
    </Dialog>
  );
}
