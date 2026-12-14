/**
 * The project's departments: name, colour and style (filled, light or
 * outline), shared by all its organizations. Each row is saved on its own;
 * deleting a department leaves its positions without one.
 */
import { useState } from "react";
import {
  DEPARTMENT_STYLES,
  type Department,
  type DepartmentStyle,
  departmentLook,
} from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, useAction } from "../../components/ui";
import { useLive } from "../../workspace/ProjectContext";

const STYLE_LABELS: Record<DepartmentStyle, string> = {
  filled: "Filled",
  light: "Light",
  outline: "Outline",
};

/** A few distinct colours to start from; the next unused one is suggested. */
const COLORS = ["#2f6fde", "#15803d", "#c2410c", "#7c3aed", "#0891b2", "#b42318", "#a16207"];

export function DepartmentsDialog({
  projectId,
  canEdit,
  onClose,
}: {
  projectId: string;
  canEdit: boolean;
  onClose(): void;
}) {
  const { data, reload } = useLive(
    () => api.organizations.departments(projectId),
    (c) => c.entityType === "department",
    [projectId],
  );
  const departments = data ?? [];
  const { busy, error, run } = useAction();
  const next = COLORS.find((c) => !departments.some((d) => d.color === c)) ?? COLORS[0]!;

  return (
    <Dialog
      title="Departments"
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <p className="pp-hint">
        Departments are shared by the project's organizations and give their positions a colour.
      </p>
      <ul className="pp-org-departments">
        {departments.map((d) => (
          <DepartmentRow
            key={`${d.id}:${d.version}`}
            department={d}
            canEdit={canEdit}
            busy={busy}
            onSave={(changes) =>
              void run(async () => {
                await api.organizations.updateDepartment(d.id, { version: d.version, ...changes });
                await reload();
              })
            }
            onDelete={() => {
              if (
                !window.confirm(
                  `Delete the department '${d.name}'? Its positions keep their place, without a department.`,
                )
              )
                return;
              void run(async () => {
                await api.organizations.deleteDepartment(d.id);
                await reload();
              });
            }}
          />
        ))}
        {canEdit && (
          <DepartmentRow
            key={`new:${departments.length}:${next}`}
            department={null}
            initialColor={next}
            canEdit
            busy={busy}
            onSave={(fields) =>
              void run(async () => {
                await api.organizations.createDepartment(projectId, {
                  name: fields.name ?? "",
                  ...fields,
                });
                await reload();
              })
            }
          />
        )}
      </ul>
      {departments.length === 0 && !canEdit && <p className="pp-hint">No departments yet.</p>}
      <ErrorText error={error} />
    </Dialog>
  );
}

function DepartmentRow({
  department,
  initialColor = "#2f6fde",
  canEdit,
  busy,
  onSave,
  onDelete,
}: {
  /** null: a new department. */
  department: Department | null;
  initialColor?: string;
  canEdit: boolean;
  busy: boolean;
  onSave(changes: { name?: string; color?: string; style?: DepartmentStyle }): void;
  onDelete?(): void;
}) {
  const [name, setName] = useState(department?.name ?? "");
  const [color, setColor] = useState(department?.color ?? initialColor);
  const [style, setStyle] = useState<DepartmentStyle>(department?.style ?? "light");
  const changed =
    !department ||
    name.trim() !== department.name ||
    color !== department.color ||
    style !== department.style;
  const look = departmentLook({ color, style });
  const label = department ? department.name : "new department";
  const save = (
    <button
      type="button"
      className={department ? undefined : "pp-primary"}
      disabled={busy || !changed || name.trim() === ""}
      onClick={() =>
        onSave(
          department
            ? {
                ...(name.trim() !== department.name && { name: name.trim() }),
                ...(color !== department.color && { color }),
                ...(style !== department.style && { style }),
              }
            : { name: name.trim(), color, style },
        )
      }
    >
      {department ? "Save" : "Add"}
    </button>
  );
  return (
    <li className={`pp-row pp-org-dept${department ? "" : " pp-org-dept-new"}`}>
      <span
        className="pp-org-swatch"
        aria-hidden
        style={{
          background: look.fill,
          color: look.text,
          border: `${look.borderWidth * 1.5}px solid ${look.border}`,
        }}
      >
        Aa
      </span>
      <input
        aria-label={department ? `Name of ${label}` : "Name of the new department"}
        name={department ? "departmentName" : "newDepartmentName"}
        value={name}
        placeholder="New department"
        disabled={!canEdit}
        onChange={(e) => setName(e.target.value)}
      />
      <input
        type="color"
        name="departmentColor"
        aria-label={`Colour of ${label}`}
        value={color}
        disabled={!canEdit}
        onChange={(e) => setColor(e.target.value)}
      />
      <select
        name="departmentStyle"
        aria-label={`Style of ${label}`}
        value={style}
        disabled={!canEdit}
        onChange={(e) => setStyle(e.target.value as DepartmentStyle)}
      >
        {DEPARTMENT_STYLES.map((s) => (
          <option key={s} value={s}>
            {STYLE_LABELS[s]}
          </option>
        ))}
      </select>
      {canEdit && save}
      {canEdit && onDelete && (
        <button
          type="button"
          className="pp-icon-button"
          aria-label={`Delete ${label}`}
          disabled={busy}
          onClick={onDelete}
        >
          ×
        </button>
      )}
    </li>
  );
}
