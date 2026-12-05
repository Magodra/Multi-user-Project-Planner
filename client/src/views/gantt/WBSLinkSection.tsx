/**
 * WBS Work Package Link Section: Link/unlink tasks to WBS work packages.
 */
import { useEffect, useState } from "react";
import type { UUID, Task, WBSElement } from "@planning/shared";
import { api } from "../../api/client";

export interface Props {
  projectId: UUID;
  task: Task;
  disabled?: boolean;
}

export function WBSLinkSection({ projectId, task, disabled = false }: Props) {
  const [linkedWorkPackageId, setLinkedWorkPackageId] = useState<UUID | null>(task.wbsWorkPackageId ?? null);
  const [availableWorkPackages, setAvailableWorkPackages] = useState<WBSElement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Load available work packages
  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        // TODO: Need an endpoint to get all work packages in a project
        // For now, we'll leave this empty
        setAvailableWorkPackages([]);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load work packages");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [projectId]);

  const handleLink = async (workPackageId: UUID | null) => {
    try {
      setSaving(true);
      setError(null);

      // Update task with WBS work package link
      await api.items.update(task.id, {
        version: task.version,
        wbsWorkPackageId: workPackageId,
      });

      setLinkedWorkPackageId(workPackageId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to link work package");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="text-sm text-gray-600">Loading work packages...</div>;
  }

  return (
    <section className="pp-dialog-section">
      <h3>WBS Work Package Link</h3>
      {error && <div className="text-red-600 text-sm mb-2">{error}</div>}
      <div>
        <label className="text-sm">
          <select
            value={linkedWorkPackageId ?? ""}
            onChange={(e) => handleLink(e.target.value ? (e.target.value as UUID) : null)}
            disabled={disabled || saving || availableWorkPackages.length === 0}
            className="w-full"
          >
            <option value="">(no work package linked)</option>
            {availableWorkPackages.map((wp) => (
              <option key={wp.id} value={wp.id}>
                {wp.calculatedWBSCode} {wp.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      {availableWorkPackages.length === 0 && (
        <p className="pp-hint text-sm mt-2">No work packages available to link.</p>
      )}
    </section>
  );
}
