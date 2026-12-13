/**
 * The task dialog's WBS section: link the task to one of the project's work
 * packages (shared by every WBS of the project; listed with their codes in the
 * master WBS), or unlink it.
 */
import { useEffect, useState } from "react";
import type { Task, UUID, WorkPackage } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";

export interface Props {
  projectId: UUID;
  task: Task;
  disabled?: boolean;
}

export function WBSLinkSection({ projectId, task, disabled = false }: Props) {
  const [linked, setLinked] = useState<UUID | null>(task.wbsWorkPackageId ?? null);
  const [workPackages, setWorkPackages] = useState<WorkPackage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    api.wbs
      .workPackages(projectId)
      .then((list) => {
        if (live) setWorkPackages(list);
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      live = false;
    };
  }, [projectId]);

  const link = async (workPackageId: UUID | null) => {
    setSaving(true);
    setError(null);
    try {
      await api.items.linkToWBSWorkPackage(task.id, workPackageId);
      setLinked(workPackageId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const list = workPackages ?? [];
  return (
    <section className="pp-dialog-section">
      <h3>WBS work package</h3>
      <ErrorText error={error} />
      <label>
        Work package
        <select
          name="wbsWorkPackageId"
          value={linked ?? ""}
          onChange={(e) => void link(e.target.value ? e.target.value : null)}
          disabled={disabled || saving || workPackages === null}
        >
          <option value="">(none)</option>
          {list.map((wp) => (
            <option key={wp.id} value={wp.id}>
              {wp.wbsCode ? `${wp.wbsCode} ${wp.title}` : wp.title}
            </option>
          ))}
        </select>
      </label>
      {workPackages !== null && list.length === 0 && (
        <p className="pp-hint">The project has no work packages yet.</p>
      )}
    </section>
  );
}
