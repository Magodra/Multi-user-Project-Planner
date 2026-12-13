/**
 * The tasks linked to a work package, from every plan, in the element form of
 * the WBS and Activity Network panels. A task opens its plan. Links are made by
 * dropping a task on the work package, or in the task dialog.
 */
import { type UUID, formatDateKey } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";
import { useLive } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";

/** Changes that can alter the links, or the names and dates shown. */
const SOURCES = new Set(["task", "plan", "changeRequest"]);

export function WorkPackageTasksSection({ elementId }: { elementId: UUID }) {
  const { openPanel } = useWorkspaceActions();
  const { data, error } = useLive(
    () => api.wbs.tasksOfWorkPackage(elementId),
    (c) => SOURCES.has(c.entityType),
    [elementId],
  );
  return (
    <section aria-label="Connected tasks">
      <h4>Connected tasks</h4>
      <ErrorText error={error} />
      {data && data.tasks.length === 0 && data.hidden === 0 && <p className="pp-hint">None.</p>}
      {data && data.tasks.length > 0 && (
        <ul className="pp-wbs-deps">
          {data.tasks.map((t) => {
            const [start, finish] = [formatDateKey(t.start), formatDateKey(t.finish)];
            return (
              <li key={t.taskId}>
                <button
                  type="button"
                  className="pp-link-button"
                  title={`Open the plan ${t.planName}`}
                  onClick={() => openPanel("gantt", { planId: t.planId }, t.planName)}
                >
                  {t.taskNumber} {t.name}
                </button>
                <div className="pp-hint">
                  {t.planName} · {start === finish ? start : `${start} – ${finish}`}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {data && data.hidden > 0 && (
        <p className="pp-hint">
          {data.hidden} {data.tasks.length > 0 ? "more " : ""}
          {data.hidden === 1 ? "task" : "tasks"} in plans you cannot read.
        </p>
      )}
    </section>
  );
}
