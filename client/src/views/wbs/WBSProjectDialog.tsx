/**
 * WBS Project Dialog: Create/edit a WBS project.
 */
import { useState } from "react";
import type { WBSProject, CreateWBSProjectInput } from "@planning/shared";
import { api } from "../../api/client";
import { ErrorText } from "../../components/ui";

export interface Props {
  wbs: WBSProject | null;
  projectId: string;
  onClose: () => void;
  onChanged: () => void;
}

export function WBSProjectDialog({ wbs, projectId, onClose, onChanged }: Props) {
  const [name, setName] = useState(wbs?.name ?? "");
  const [description, setDescription] = useState(wbs?.description ?? "");
  const [projectNumber, setProjectNumber] = useState(String(wbs?.projectNumber ?? ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !projectNumber.trim()) {
      setError("Name and project number are required");
      return;
    }

    try {
      setSaving(true);
      setError(null);
      const input: CreateWBSProjectInput = { name, description, projectNumber: parseInt(projectNumber, 10) };
      if (wbs) {
        await api.wbs.updateProject(wbs.id, input);
      } else {
        await api.wbs.createProject(projectId, input);
      }
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save WBS project");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!wbs) return;
    if (!confirm("Delete this WBS project? This cannot be undone.")) return;
    try {
      setSaving(true);
      setError(null);
      await api.wbs.deleteProject(wbs.id);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete WBS project");
      setSaving(false);
    }
  };

  return (
    <div className="pp-dialog-overlay" onClick={onClose}>
      <div className="pp-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="pp-dialog-header">
          <h2>{wbs ? "Edit WBS Project" : "New WBS Project"}</h2>
          <button type="button" className="pp-btn-icon" onClick={onClose} aria-label="Close" disabled={saving}>
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="pp-dialog-form">
          <ErrorText error={error} />

          <div className="pp-form-group">
            <label htmlFor="wbs-name">Project Name *</label>
            <input
              id="wbs-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Phase 1"
              autoFocus
              disabled={saving}
            />
          </div>

          <div className="pp-form-group">
            <label htmlFor="wbs-number">Project Number *</label>
            <input
              id="wbs-number"
              type="text"
              value={projectNumber}
              onChange={(e) => setProjectNumber(e.target.value)}
              placeholder="e.g., 1"
              disabled={saving}
            />
          </div>

          <div className="pp-form-group">
            <label htmlFor="wbs-description">Description</label>
            <textarea
              id="wbs-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              rows={3}
              disabled={saving}
            />
          </div>

          <div className="pp-dialog-actions">
            <button type="button" onClick={onClose} className="pp-btn pp-btn-secondary" disabled={saving}>
              Cancel
            </button>
            {wbs && (
              <button type="button" onClick={handleDelete} className="pp-btn pp-btn-danger" disabled={saving}>
                Delete
              </button>
            )}
            <button type="submit" className="pp-btn pp-btn-primary" disabled={saving}>
              {saving ? "Saving..." : wbs ? "Update" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
