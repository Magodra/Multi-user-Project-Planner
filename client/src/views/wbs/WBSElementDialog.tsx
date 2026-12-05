/**
 * WBS Element Dialog: Create/edit a WBS element within a WBS project.
 */
import { useState } from "react";
import type { UUID, WBSElement } from "@planning/shared";
import { api } from "../../api/client";

export interface Props {
  wbsProjectId: UUID;
  parentId: UUID | null; // null for top-level element
  element?: WBSElement; // undefined for create, defined for edit
  onSave: (element: WBSElement) => void;
  onCancel: () => void;
}

export function WBSElementDialog({
  wbsProjectId,
  parentId,
  element,
  onSave,
  onCancel,
}: Props) {
  const [title, setTitle] = useState(element?.title ?? "");
  const [code, setCode] = useState(element?.code ?? "");
  const [description, setDescription] = useState(element?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEdit = !!element;
  const dialogTitle = isEdit ? `Edit: ${element.title}` : "New WBS Element";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !code.trim()) {
      setError("Title and code are required");
      return;
    }

    // Validate code format (alphanumeric and basic symbols)
    if (!/^[a-zA-Z0-9._-]+$/.test(code)) {
      setError("Code can only contain letters, numbers, dots, dashes, and underscores");
      return;
    }

    try {
      setSaving(true);
      setError(null);

      let result: WBSElement;

      if (isEdit && element) {
        // Update existing element
        result = await api.wbs.updateElement(element.id, {
          version: element.version,
          title,
          code,
          description: description || "",
        });
      } else {
        // Create new element
        result = await api.wbs.createElement({
          wbsProjectId,
          parentId,
          title,
          code,
          description: description || "",
        });
      }

      onSave(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save element";
      setError(message);
      setSaving(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <div className="dialog-header">
          <h2>{dialogTitle}</h2>
          <button type="button" className="btn-icon" onClick={onCancel} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="dialog-form">
          {error && <div className="error-message">{error}</div>}

          <div className="form-group">
            <label htmlFor="title">Title *</label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Phase 1 Design"
              autoFocus
              disabled={saving}
            />
            <small>Display name for this element</small>
          </div>

          <div className="form-group">
            <label htmlFor="code">Code *</label>
            <input
              id="code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g., 1, 1.1, 1.1.2"
              disabled={saving}
            />
            <small>Unique within this level (e.g., "1", "1.1", "1.1.2")</small>
          </div>

          <div className="form-group">
            <label htmlFor="description">Description</label>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description of this element"
              rows={3}
              disabled={saving}
            />
          </div>

          {isEdit && element && (
            <div className="form-info">
              <strong>Full WBS Code:</strong> {element.calculatedWBSCode}
              <br />
              <strong>Type:</strong> {element.isWorkPackage ? "Work Package (Leaf)" : "Container"}
              <br />
              <strong>ID:</strong> {element.id}
            </div>
          )}

          <div className="dialog-actions">
            <button type="button" onClick={onCancel} className="btn-secondary" disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? "Saving..." : isEdit ? "Update" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
