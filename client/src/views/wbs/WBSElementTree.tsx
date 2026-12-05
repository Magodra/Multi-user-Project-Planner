/**
 * WBS Element Tree: Hierarchical tree of WBS elements within a project.
 */
import { useEffect, useState } from "react";
import { type UUID } from "@planning/shared";
import { api } from "../../api/client";

export interface WBSElement {
  id: UUID;
  wbsProjectId: UUID;
  projectId: UUID;
  title: string;
  code: string;
  description?: string;
  wbsIndex: number;
  calculatedWBSCode: string;
  parentId: UUID | null;
  isWorkPackage: boolean;
  sortOrder: number;
  version: number;
}

export interface Props {
  wbsProjectId: UUID;
}

export function WBSElementTree({ wbsProjectId }: Props) {
  const [elements, setElements] = useState<WBSElement[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<UUID>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const data = await api.wbs.getElementTree(wbsProjectId);
        setElements(data);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load WBS elements");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [wbsProjectId]);

  const toggleExpanded = (id: UUID) => {
    const next = new Set(expandedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setExpandedIds(next);
  };

  const handleDelete = async (id: UUID) => {
    if (!confirm("Delete this element? This cannot be undone.")) return;
    try {
      await api.wbs.deleteElement(id);
      setElements(elements.filter((e) => e.id !== id));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete element");
    }
  };

  const handleAddChild = (_parentId: UUID) => {
    // TODO: Open dialog to create child element
  };

  const handleMoveUp = async (_element: WBSElement) => {
    // TODO: Reorder up
  };

  const handleMoveDown = async (_element: WBSElement) => {
    // TODO: Reorder down
  };

  const handleIndent = async (_element: WBSElement) => {
    // TODO: Indent into previous sibling
  };

  const handleOutdent = async (_element: WBSElement) => {
    if (!_element.parentId) return; // Already at root
    // TODO: Outdent one level up
  };

  if (loading) {
    return <div className="wbs-loading">Loading elements...</div>;
  }

  if (error) {
    return <div className="wbs-error">{error}</div>;
  }

  // Build tree structure: elements with parentId are shown as children
  const rootElements = elements.filter((e) => !e.parentId);

  const renderElement = (element: WBSElement, depth: number): React.ReactNode[] => {
    const children = elements.filter((e) => e.parentId === element.id);
    const isExpanded = expandedIds.has(element.id);
    const hasChildren = children.length > 0;

    const result: React.ReactNode[] = [
      <div key={element.id} className="wbs-element-row" style={{ paddingLeft: `${depth * 24}px` }}>
        <div className="wbs-element-content">
          <button
            type="button"
            className="toggle-btn"
            onClick={() => toggleExpanded(element.id)}
            disabled={!hasChildren}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            {hasChildren && (isExpanded ? "▼" : "▶")}
          </button>

          <span className="wbs-code">{element.calculatedWBSCode}</span>
          <span className="wbs-title">{element.title}</span>
          {element.isWorkPackage && <span className="wbs-badge">Work Package</span>}
        </div>

        <div className="wbs-element-actions">
          <button
            type="button"
            className="btn-icon"
            onClick={() => handleAddChild(element.id)}
            disabled={element.isWorkPackage}
            title="Add child element"
          >
            ➕
          </button>

          <button
            type="button"
            className="btn-icon"
            onClick={() => handleMoveUp(element)}
            title="Move up"
          >
            ⬆
          </button>

          <button
            type="button"
            className="btn-icon"
            onClick={() => handleMoveDown(element)}
            title="Move down"
          >
            ⬇
          </button>

          <button
            type="button"
            className="btn-icon"
            onClick={() => handleIndent(element)}
            title="Indent"
          >
            →
          </button>

          <button
            type="button"
            className="btn-icon"
            onClick={() => handleOutdent(element)}
            title="Outdent"
            disabled={!element.parentId}
          >
            ←
          </button>

          <button
            type="button"
            className="btn-icon"
            onClick={() => handleDelete(element.id)}
            title="Delete element"
          >
            🗑
          </button>
        </div>
      </div>,
    ];

    // Add children if expanded
    if (isExpanded && hasChildren) {
      for (const child of children.sort((a, b) => a.sortOrder - b.sortOrder)) {
        result.push(...renderElement(child, depth + 1));
      }
    }

    return result;
  };

  return (
    <div className="wbs-element-tree">
      {rootElements.length === 0 ? (
        <div className="empty-state">
          <p>No elements in this WBS project.</p>
          <button type="button" className="btn-secondary" onClick={() => handleAddChild(wbsProjectId)}>
            Create first element
          </button>
        </div>
      ) : (
        rootElements
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .flatMap((e) => renderElement(e, 0))
      )}
    </div>
  );
}
