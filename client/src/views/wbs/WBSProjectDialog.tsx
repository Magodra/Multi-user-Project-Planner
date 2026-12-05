/**
 * WBS Project Dialog: Create/edit a WBS project.
 */
import { useState } from "react";

export interface Props {
  onSave: (name: string, description: string, projectNumber: string) => Promise<void>;
  onCancel: () => void;
}

export function WBSProjectDialog({ onSave, onCancel }: Props) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [projectNumber, setProjectNumber] = useState("");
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
      await onSave(name, description, projectNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save WBS project");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <div className="dialog-header">
          <h2>New WBS Project</h2>
          <button type="button" className="btn-icon" onClick={onCancel} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="dialog-form">
          {error && <div className="error-message">{error}</div>}

          <div className="form-group">
            <label htmlFor="name">Name *</label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Construction WBS"
              autoFocus
            />
          </div>

          <div className="form-group">
            <label htmlFor="projectNumber">Project Number *</label>
            <input
              id="projectNumber"
              type="text"
              value={projectNumber}
              onChange={(e) => setProjectNumber(e.target.value)}
              placeholder="e.g., 1"
            />
          </div>

          <div className="form-group">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              rows={3}
            />
          </div>

          <div className="dialog-actions">
            <button type="button" onClick={onCancel} className="btn-secondary" disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? "Creating..." : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
