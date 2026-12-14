/**
 * The selected position, beside the org chart: its title, holder (a project
 * member or vacant), department, whom it reports to, whether it is an
 * assistant, and its 2nd and 3rd reporting lines. Changes are saved together
 * with Save. Lines drawn in the chart are saved at once.
 */
import { useEffect, useRef, useState } from "react";
import {
  type Department,
  ORG_LAYOUTS,
  ORG_LAYOUT_LABELS,
  type OrgLayout,
  type OrgPosition,
  type ReportingLevel,
  type ReportingLine,
  type UpdatePositionInput,
  levelOf,
  lineLabelOf,
  type OrgLineLabels,
} from "@planning/shared";
import { UserAvatar } from "../../components/UserAvatar";
import { useProjectMembers } from "../../components/ResourcesField";
import { Field } from "../../components/ui";
import { useProject } from "../../workspace/ProjectContext";
import { possibleLineManagers, possibleManagers, subordinatesOf } from "./orgGraph";

export function PositionForm({
  position,
  positions,
  departments,
  canEdit,
  busy,
  focusTitle,
  onFocused,
  onSave,
  onSelect,
  onDrawLine,
  onLevelLayout,
  onEditDepartments,
  onClose,
  lineLabels,
}: {
  position: OrgPosition;
  positions: OrgPosition[];
  departments: Department[];
  canEdit: boolean;
  busy: boolean;
  /** Focus the title (a new position), then call `onFocused`. */
  focusTitle: boolean;
  onFocused(): void;
  onSave(changes: Omit<UpdatePositionInput, "version">): void;
  onSelect(id: string): void;
  /** Draw a reporting line in the chart: click the manager. */
  onDrawLine(level: ReportingLevel): void;
  /** Draw the subordinates of every position on a level (1 = top) this way; saved at once. */
  onLevelLayout(level: number, layout: OrgLayout): void;
  onEditDepartments(): void;
  onClose(): void;
  /** The organization's names of its reporting lines. */
  lineLabels?: OrgLineLabels;
}) {
  // A level in the lists: its own name, or "2nd" / "3rd".
  const shortName = (level: ReportingLevel) =>
    lineLabels?.[`${level}`]?.trim() || (level === 2 ? "2nd" : "3rd");
  const { users } = useProject();
  const members = useProjectMembers(position.projectId);
  const [title, setTitle] = useState(position.title);
  const [userId, setUserId] = useState(position.userId ?? "");
  const [departmentId, setDepartmentId] = useState(position.departmentId ?? "");
  const [parentId, setParentId] = useState(position.parentId ?? "");
  const [assistant, setAssistant] = useState(position.assistant);
  const [lines, setLines] = useState<ReportingLine[]>(position.reportsTo);
  const [layout, setLayout] = useState<OrgLayout>(position.layout ?? "auto");
  const [newManager, setNewManager] = useState("");
  const [newLevel, setNewLevel] = useState<ReportingLevel>(2);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusTitle || busy) return;
    titleRef.current?.focus();
    titleRef.current?.select();
    onFocused();
  }, [focusTitle, busy, onFocused]);

  const byId = new Map(positions.map((p) => [p.id, p]));
  const holder = (p: OrgPosition | undefined) =>
    p?.userId ? (users.find((u) => u.id === p.userId)?.displayName ?? "Unknown user") : null;
  const positionText = (p: OrgPosition | undefined) => {
    if (!p) return "Another position";
    const name = holder(p);
    return name ? `${p.title} (${name})` : p.title;
  };
  const hasSubordinates = subordinatesOf(positions, position.id).length > 0;
  // The holder may have left the project; then it is still offered.
  const holders =
    position.userId && !members.some((m) => m.id === position.userId)
      ? [...members, ...users.filter((u) => u.id === position.userId)]
      : members;
  const managers = possibleManagers(positions, position);
  const draft = { ...position, parentId: parentId || null };
  const lineManagers = possibleLineManagers(positions, draft).filter(
    (m) => !lines.some((l) => l.managerId === m.id),
  );

  const changes: Omit<UpdatePositionInput, "version"> = {
    ...(title.trim() !== position.title && { title: title.trim() }),
    ...((userId || null) !== position.userId && { userId: userId || null }),
    ...((departmentId || null) !== position.departmentId && {
      departmentId: departmentId || null,
    }),
    ...((parentId || null) !== position.parentId && { parentId: parentId || null }),
    ...(assistant !== position.assistant && { assistant }),
    ...(JSON.stringify(lines) !== JSON.stringify(position.reportsTo) && { reportsTo: lines }),
    ...(layout !== (position.layout ?? "auto") && { layout }),
  };
  const level = levelOf(positions, position.id);
  const changed = Object.keys(changes).length > 0;
  const canSave = changed && title.trim() !== "" && !busy;
  const reset = () => {
    setTitle(position.title);
    setUserId(position.userId ?? "");
    setDepartmentId(position.departmentId ?? "");
    setParentId(position.parentId ?? "");
    setAssistant(position.assistant);
    setLines(position.reportsTo);
    setLayout(position.layout ?? "auto");
  };
  const name = holder(position);
  const user = users.find((u) => u.id === position.userId);

  return (
    <aside className="pp-wbs-form pp-org-form" aria-label="Position">
      <header>
        <UserAvatar name={name ?? "–"} picture={user?.picture} />
        <h3>{position.title}</h3>
        <button type="button" className="pp-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <p className="pp-hint">{name ?? "Vacant"}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) onSave(changes);
        }}
      >
        <fieldset className="pp-wbs-fieldset" disabled={busy || !canEdit}>
          <Field label="Title">
            <input
              ref={titleRef}
              name="positionTitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Held by">
            <select name="positionUser" value={userId} onChange={(e) => setUserId(e.target.value)}>
              <option value="">Vacant</option>
              {holders.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department">
            <div className="pp-row pp-org-department-row">
              <select
                name="positionDepartment"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">None</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              {canEdit && (
                <button type="button" onClick={onEditDepartments} title="Edit the departments">
                  Departments…
                </button>
              )}
            </div>
          </Field>
          <Field label="Reports to">
            <select
              name="positionParent"
              value={parentId}
              onChange={(e) => {
                setParentId(e.target.value);
                if (!e.target.value) setAssistant(false);
                // The new primary manager is no longer a 2nd or 3rd one.
                setLines((list) => list.filter((l) => l.managerId !== e.target.value));
              }}
            >
              <option value="">Nobody (top of the organization)</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {positionText(m)}
                </option>
              ))}
            </select>
          </Field>
          <label
            className="pp-check"
            title={
              hasSubordinates
                ? "A position with subordinates cannot be an assistant"
                : !parentId
                  ? "An assistant assists the position it reports to"
                  : "Shown beside the line down from the position it reports to"
            }
          >
            <input
              type="checkbox"
              name="positionAssistant"
              checked={assistant}
              disabled={!assistant && (hasSubordinates || !parentId)}
              onChange={(e) => setAssistant(e.target.checked)}
            />
            Assistant
          </label>
          {!assistant && (
            <div className="pp-row pp-org-layout-row">
              <Field label="Subordinates shown as">
                <select
                  name="positionLayout"
                  value={layout}
                  title="Tree: in a row below. List: in a column. Automatic: a row, but a column when none of them has subordinates."
                  onChange={(e) => setLayout(e.target.value as OrgLayout)}
                >
                  {ORG_LAYOUTS.map((l) => (
                    <option key={l} value={l}>
                      {ORG_LAYOUT_LABELS[l]}
                    </option>
                  ))}
                </select>
              </Field>
              {canEdit && (
                <button
                  type="button"
                  title={`Show the subordinates of every position on level ${level} as '${ORG_LAYOUT_LABELS[layout]}' (saved at once)`}
                  onClick={() => onLevelLayout(level, layout)}
                >
                  For all on level {level}
                </button>
              )}
            </div>
          )}

          <h4>Other reporting lines</h4>
          {lines.length === 0 ? (
            <p className="pp-hint">None.</p>
          ) : (
            <ul className="pp-wbs-deps">
              {lines.map((l) => (
                <li key={l.managerId}>
                  <div className="pp-row">
                    <select
                      name="lineLevel"
                      aria-label={`Level of the line to ${byId.get(l.managerId)?.title ?? ""}`}
                      value={l.level}
                      onChange={(e) =>
                        setLines((list) =>
                          list.map((x) =>
                            x.managerId === l.managerId
                              ? { ...x, level: Number(e.target.value) as ReportingLevel }
                              : x,
                          ),
                        )
                      }
                    >
                      <option value={2}>{shortName(2)}</option>
                      <option value={3}>{shortName(3)}</option>
                    </select>
                    <button
                      type="button"
                      className="pp-link-button"
                      onClick={() => onSelect(l.managerId)}
                    >
                      {positionText(byId.get(l.managerId))}
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        className="pp-icon-button"
                        aria-label={`Remove the line to ${byId.get(l.managerId)?.title ?? ""}`}
                        onClick={() =>
                          setLines((list) => list.filter((x) => x.managerId !== l.managerId))
                        }
                      >
                        ×
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canEdit && lineManagers.length > 0 && (
            <div className="pp-row pp-org-add-line">
              <select
                name="newLineLevel"
                aria-label="Level of the new reporting line"
                value={newLevel}
                onChange={(e) => setNewLevel(Number(e.target.value) as ReportingLevel)}
              >
                <option value={2}>{shortName(2)}</option>
                <option value={3}>{shortName(3)}</option>
              </select>
              <select
                name="newLineManager"
                aria-label="Reports also to"
                value={newManager}
                onChange={(e) => setNewManager(e.target.value)}
              >
                <option value="">Reports also to…</option>
                {lineManagers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {positionText(m)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!newManager}
                onClick={() => {
                  setLines((list) => [...list, { managerId: newManager, level: newLevel }]);
                  setNewManager("");
                }}
              >
                Add
              </button>
            </div>
          )}

          {canEdit && (
            <div className="pp-row">
              <button type="submit" className="pp-primary" disabled={!canSave}>
                Save
              </button>
              <button type="button" disabled={!changed || busy} onClick={reset}>
                Reset
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {canEdit && (
        <div className="pp-row pp-wbs-actions">
          <button
            type="button"
            disabled={busy}
            title={`Click the position '${position.title}' also reports to`}
            onClick={() => onDrawLine(2)}
          >
            Draw {lineLabelOf({ lineLabels }, 2)}…
          </button>
          <button
            type="button"
            disabled={busy}
            title={`Click the position '${position.title}' also reports to`}
            onClick={() => onDrawLine(3)}
          >
            Draw {lineLabelOf({ lineLabels }, 3)}…
          </button>
        </div>
      )}
    </aside>
  );
}
