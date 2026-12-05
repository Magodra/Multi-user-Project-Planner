/**
 * WBS Element Tree: Hierarchical tree of WBS elements within a project.
 */
import { useEffect, useState } from "react";
import type { UUID, WBSElement as WBSElementType } from "@planning/shared";
import { api } from "../../api/client";
import { WBSElementDialog } from "./WBSElementDialog";
import { useWBSDropTarget } from "../../workspace/panels";

interface ElementRowProps {
  element: WBSElementType;
  depth: number;
  isExpanded: boolean;
  hasChildren: boolean;
  onToggleExpanded: (id: UUID) => void;
  onEdit: (element: WBSElementType) => void;
  onAddChild: (parentId: UUID) => void;
  onMoveUp: (element: WBSElementType) => void;
  onMoveDown: (element: WBSElementType) => void;
  onIndent: (element: WBSElementType) => void;
  onOutdent: (element: WBSElementType) => void;
  onDelete: (id: UUID) => void;
}

function ElementRow({
  element,
  depth,
  isExpanded,
  hasChildren,
  onToggleExpanded,
  onEdit,
  onAddChild,
  onMoveUp,
  onMoveDown,
  onIndent,
  onOutdent,
  onDelete,
}: ElementRowProps) {
  const { setNodeRef, isOver } = useWBSDropTarget(element.id, element.isWorkPackage);

  return (
    <div
      ref={setNodeRef}
      className={`wbs-element-row${isOver && element.isWorkPackage ? " wbs-drop-over" : ""}`}
      style={{ paddingLeft: `${depth * 24}px` }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        // The drop is handled by ProjectWorkspace.onDragEnd via dnd-kit
        // This is just for visual feedback
      }}
    >
      <div className="wbs-element-content">
        <button
          type="button"
          className="toggle-btn"
          onClick={() => onToggleExpanded(element.id)}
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
          onClick={() => onEdit(element)}
          title="Edit element"
        >
          ✎
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onAddChild(element.id)}
          disabled={element.isWorkPackage}
          title="Add child element"
        >
          ➕
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onMoveUp(element)}
          title="Move up"
        >
          ⬆
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onMoveDown(element)}
          title="Move down"
        >
          ⬇
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onIndent(element)}
          title="Indent"
        >
          →
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onOutdent(element)}
          title="Outdent"
          disabled={!element.parentId}
        >
          ←
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={() => onDelete(element.id)}
          title="Delete element"
        >
          🗑
        </button>
      </div>
    </div>
  );
}

export interface Props {
  wbsProjectId: UUID;
}

export function WBSElementTree({ wbsProjectId }: Props) {
  const [elements, setElements] = useState<WBSElementType[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<UUID>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [dialogState, setDialogState] = useState<{
    mode: "create" | "edit";
    parentId: UUID | null;
    element?: WBSElementType;
  } | null>(null);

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

  const handleAddChild = (parentId: UUID) => {
    // Check if parent is a work package - cannot add children to work packages
    const parent = elements.find((e) => e.id === parentId);
    if (parent?.isWorkPackage) {
      setError("Cannot add children to a work package (leaf node)");
      return;
    }

    setDialogState({
      mode: "create",
      parentId,
      element: undefined,
    });
  };

  const handleEditElement = (element: WBSElementType) => {
    setDialogState({
      mode: "edit",
      parentId: element.parentId,
      element,
    });
  };

  const handleMoveUp = async (element: WBSElementType) => {
    // Find siblings and swap sort order with the one above
    const siblings = elements.filter(
      (e) => e.parentId === element.parentId && e.wbsProjectId === wbsProjectId,
    );
    siblings.sort((a, b) => a.sortOrder - b.sortOrder);

    const currentIndex = siblings.findIndex((e) => e.id === element.id);
    if (currentIndex <= 0) return; // Already at top

    const sibling = siblings[currentIndex - 1];
    if (!sibling) return;

    try {
      setError(null);
      // Swap sort orders
      await api.wbs.updateElement(element.id, {
        version: element.version,
        sortOrder: sibling.sortOrder,
      });
      await api.wbs.updateElement(sibling.id, {
        version: sibling.version,
        sortOrder: element.sortOrder,
      });

      // Update local state
      setElements(
        elements.map((e) => {
          if (e.id === element.id) return { ...e, sortOrder: sibling.sortOrder };
          if (e.id === sibling.id) return { ...e, sortOrder: element.sortOrder };
          return e;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to move element up");
    }
  };

  const handleMoveDown = async (element: WBSElementType) => {
    // Find siblings and swap sort order with the one below
    const siblings = elements.filter(
      (e) => e.parentId === element.parentId && e.wbsProjectId === wbsProjectId,
    );
    siblings.sort((a, b) => a.sortOrder - b.sortOrder);

    const currentIndex = siblings.findIndex((e) => e.id === element.id);
    if (currentIndex >= siblings.length - 1) return; // Already at bottom

    const sibling = siblings[currentIndex + 1];
    if (!sibling) return;

    try {
      setError(null);
      // Swap sort orders
      await api.wbs.updateElement(element.id, {
        version: element.version,
        sortOrder: sibling.sortOrder,
      });
      await api.wbs.updateElement(sibling.id, {
        version: sibling.version,
        sortOrder: element.sortOrder,
      });

      // Update local state
      setElements(
        elements.map((e) => {
          if (e.id === element.id) return { ...e, sortOrder: sibling.sortOrder };
          if (e.id === sibling.id) return { ...e, sortOrder: element.sortOrder };
          return e;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to move element down");
    }
  };

  const handleIndent = async (element: WBSElementType) => {
    // Cannot indent if no parent or at root
    if (!element.parentId) return;

    // Find the sibling above this element to use as new parent
    const siblings = elements.filter(
      (e) => e.parentId === element.parentId && e.wbsProjectId === wbsProjectId,
    );
    siblings.sort((a, b) => a.sortOrder - b.sortOrder);

    const currentIndex = siblings.findIndex((e) => e.id === element.id);
    if (currentIndex <= 0) return; // Cannot indent if first sibling

    const newParent = siblings[currentIndex - 1];
    if (!newParent || newParent.isWorkPackage) return; // Cannot indent under work package

    try {
      setError(null);
      // Move element under new parent, as last child
      const newSortOrder = (Math.max(...elements
        .filter((e) => e.parentId === newParent.id)
        .map((e) => e.sortOrder), 0) + 1);

      await api.wbs.updateElement(element.id, {
        version: element.version,
        parentId: newParent.id,
        sortOrder: newSortOrder,
      });

      // Update local state
      setElements(
        elements.map((e) => {
          if (e.id === element.id) {
            return { ...e, parentId: newParent.id, sortOrder: newSortOrder };
          }
          return e;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to indent element");
    }
  };

  const handleOutdent = async (element: WBSElementType) => {
    if (!element.parentId) return; // Already at root

    const currentParent = elements.find((e) => e.id === element.parentId);
    if (!currentParent || !currentParent.parentId) return; // Parent is at root

    try {
      setError(null);
      // Move element to parent's level, right after parent
      const newSortOrder = (currentParent.sortOrder + 1);

      await api.wbs.updateElement(element.id, {
        version: element.version,
        parentId: currentParent.parentId,
        sortOrder: newSortOrder,
      });

      // Adjust sort orders for siblings that were between parent and new position
      const affectedSiblings = elements.filter(
        (e) =>
          e.parentId === currentParent.parentId &&
          e.sortOrder > currentParent.sortOrder &&
          e.id !== element.id,
      );

      await Promise.all(
        affectedSiblings.map((e) =>
          api.wbs.updateElement(e.id, {
            version: e.version,
            sortOrder: e.sortOrder + 1,
          }),
        ),
      );

      // Update local state
      setElements(
        elements.map((e) => {
          if (e.id === element.id) {
            return { ...e, parentId: currentParent.parentId, sortOrder: newSortOrder };
          }
          if (affectedSiblings.find((s) => s.id === e.id)) {
            return { ...e, sortOrder: e.sortOrder + 1 };
          }
          return e;
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to outdent element");
    }
  };


  if (loading) {
    return <div className="wbs-loading">Loading elements...</div>;
  }

  if (error) {
    return <div className="wbs-error">{error}</div>;
  }

  // Build tree structure: elements with parentId are shown as children
  const rootElements = elements.filter((e) => !e.parentId);

  const renderElement = (element: WBSElementType, depth: number): React.ReactNode[] => {
    const children = elements.filter((e) => e.parentId === element.id);
    const isExpanded = expandedIds.has(element.id);
    const hasChildren = children.length > 0;

    const result: React.ReactNode[] = [
      <ElementRow
        key={element.id}
        element={element}
        depth={depth}
        isExpanded={isExpanded}
        hasChildren={hasChildren}
        onToggleExpanded={toggleExpanded}
        onEdit={handleEditElement}
        onAddChild={handleAddChild}
        onMoveUp={handleMoveUp}
        onMoveDown={handleMoveDown}
        onIndent={handleIndent}
        onOutdent={handleOutdent}
        onDelete={handleDelete}
      />,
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
    <>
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

      {dialogState && (
        <WBSElementDialog
          wbsProjectId={wbsProjectId}
          parentId={dialogState.parentId}
          element={dialogState.element}
          onSave={(element) => {
            setElements(
              dialogState.mode === "create"
                ? [...elements, element]
                : elements.map((e) => (e.id === element.id ? element : e)),
            );
            setDialogState(null);
          }}
          onCancel={() => setDialogState(null)}
        />
      )}
    </>
  );
}
