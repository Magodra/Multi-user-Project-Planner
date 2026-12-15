/**
 * Form right of a WBS or Activity Network graph: edit the selected element and
 * its dependencies. Structure changes (add, move, indent, delete) are made in
 * the graph, from the node's menu.
 */
import { ProgressField } from "../../components/ProgressField";
import { ResourcesField } from "../../components/ResourcesField";
import { useEffect, useRef, useState } from "react";
import {
  type UpdateWBSDependencyInput,
  type WBSDependency,
  type WBSDependencyType,
  type WBSNode,
  type WBSLagUnit,
  type WBSProject,
  wbsCodeText,
} from "@planning/shared";
import { Field } from "../../components/ui";
import { ProductLinksSection } from "../products/ProductLinksSection";
import { WorkPackageTasksSection } from "./WorkPackageTasksSection";

const TYPES: { value: WBSDependencyType; text: string }[] = [
  { value: "FS", text: "FS: finish to start" },
  { value: "SS", text: "SS: start to start" },
  { value: "FF", text: "FF: finish to finish" },
  { value: "SF", text: "SF: start to finish" },
];
const UNITS: { value: WBSLagUnit; text: string }[] = [
  { value: "h", text: "hours" },
  { value: "d", text: "days" },
  { value: "w", text: "weeks" },
  { value: "mo", text: "months" },
  { value: "y", text: "years" },
];

export type DependencyPatch = Omit<UpdateWBSDependencyInput, "version">;

/**
 * Moves of an element in its WBS (null: not possible there): up/down among its
 * siblings, left one level up (outdent), right under the summary element above (indent).
 */
export interface ElementMoves {
  up: (() => void) | null;
  down: (() => void) | null;
  left: (() => void) | null;
  right: (() => void) | null;
}

const MOVES: { key: keyof ElementMoves; symbol: string; label: string }[] = [
  { key: "up", symbol: "↑", label: "Move up (before the sibling above)" },
  { key: "down", symbol: "↓", label: "Move down (after the sibling below)" },
  { key: "left", symbol: "←", label: "Move left (outdent: one level up, after its parent)" },
  { key: "right", symbol: "→", label: "Move right (indent: under the summary element above)" },
];

export function WBSElementForm({
  element,
  elements,
  dependencies,
  canEdit,
  busy,
  onSave,
  onClose,
  onSelectElement,
  onLink,
  onUpdateDependency,
  onRemoveDependency,
  focusTitle = false,
  onFocused,
  onAddChild,
  onCreateTasks,
  moves,
}: {
  element: WBSNode;
  elements: WBSNode[];
  /** Dependencies of the element's WBS (the form shows the element's own). */
  dependencies: WBSDependency[];
  /** Without it the form only shows the data. */
  canEdit: boolean;
  busy: boolean;
  onSave(input: {
    title: string;
    description: string;
    progress?: number;
    resourceIds?: string[];
  }): void;
  onClose(): void;
  /** Show another element (the other end of a dependency). */
  onSelectElement(id: string): void;
  /** Start linking: the next element clicked in the graph depends on this one. */
  onLink(): void;
  onUpdateDependency(dependency: WBSDependency, patch: DependencyPatch): void;
  onRemoveDependency(dependency: WBSDependency): void;
  /** Add a sub-element (summary elements only; omitted where the panel cannot add elements). */
  onAddChild?(isWorkPackage: boolean): void;
  /** Open the dialog that creates a task for each work package below this summary element. */
  onCreateTasks?(): void;
  /** Move buttons (the WBS panel; omitted in activity networks, which have no hierarchy). */
  moves?: ElementMoves;
  /** A new element: focus the title with its text selected, ready to type over. */
  focusTitle?: boolean;
  onFocused?(): void;
}) {
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusTitle || busy) return;
    titleRef.current?.focus();
    titleRef.current?.select();
    onFocused?.();
  }, [focusTitle, busy, onFocused]);
  const [title, setTitle] = useState(element.title);
  const [description, setDescription] = useState(element.description ?? "");
  const [progress, setProgress] = useState(element.progress);
  const savedResources = element.resourceIds ?? [];
  const [resourceIds, setResourceIds] = useState(savedResources);

  const progressChanged = element.isWorkPackage && progress !== element.progress;
  const resourcesChanged =
    element.isWorkPackage &&
    (resourceIds.length !== savedResources.length ||
      resourceIds.some((id, i) => id !== savedResources[i]));
  const changed =
    title !== element.title ||
    description !== (element.description ?? "") ||
    progressChanged ||
    resourcesChanged;
  const canSave = changed && title.trim() !== "" && !busy;
  const save = () => {
    if (canSave)
      onSave({
        title: title.trim(),
        description,
        ...(progressChanged && progress !== null && { progress }),
        ...(resourcesChanged && { resourceIds }),
      });
  };

  const incoming = dependencies.filter((d) => d.toElementId === element.id);
  const outgoing = dependencies.filter((d) => d.fromElementId === element.id);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const rows = (list: WBSDependency[], other: (d: WBSDependency) => string) =>
    list.length === 0 ? (
      <p className="pp-hint">None.</p>
    ) : (
      <ul className="pp-wbs-deps">
        {list.map((d) => (
          <DependencyRow
            key={`${d.id}:${d.version}`}
            dependency={d}
            other={byId.get(other(d))}
            canEdit={canEdit}
            busy={busy}
            onSelect={onSelectElement}
            onUpdate={(patch) => onUpdateDependency(d, patch)}
            onRemove={() => onRemoveDependency(d)}
          />
        ))}
      </ul>
    );

  return (
    <aside className="pp-wbs-form" aria-label="WBS element">
      <header>
        <h3>
          <span className="pp-wbs-form-code">{wbsCodeText(element)}</span> {element.title}
        </h3>
        <button type="button" className="pp-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      {canEdit && moves && (
        // The same button group as the Gantt toolbar's ↑ ↓ ← →.
        <div className="pp-row pp-wbs-moves">
          <span className="pp-button-group" role="group" aria-label="Move">
            {MOVES.map((m) => (
              <button
                key={m.key}
                type="button"
                aria-label={m.label}
                title={m.label}
                disabled={busy || !moves[m.key]}
                onClick={() => moves[m.key]?.()}
              >
                {m.symbol}
              </button>
            ))}
          </span>
        </div>
      )}
      <p className="pp-hint">
        {element.isWorkPackage
          ? `Work package: in every WBS and activity network of the project. Title and description are shared; the code follows from its place in ${element.masterWBSCode ? "this WBS, with its code in the master WBS in brackets" : "the WBS"}.`
          : "Summary element: in this WBS only. Its code follows from its place."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {/* Disabled while a change is saved: the form is redrawn with the saved element. */}
        <fieldset className="pp-wbs-fieldset" disabled={busy || !canEdit}>
          <Field label="Title">
            <input
              ref={titleRef}
              name="wbsElementTitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Description">
            <textarea
              name="wbsElementDescription"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <ProgressField
            name="wbsElementProgress"
            value={progress}
            onChange={setProgress}
            disabled={!canEdit}
            {...(!element.isWorkPackage && {
              rolledUp:
                "The progress of a summary element is the mean of the work packages below it.",
            })}
          />
          {element.isWorkPackage && (
            <ResourcesField
              projectId={element.projectId}
              value={resourceIds}
              onChange={setResourceIds}
              disabled={busy || !canEdit}
            />
          )}
          {canEdit && (
            <div className="pp-row">
              <button type="submit" className="pp-primary" disabled={!canSave}>
                Save
              </button>
              <button
                type="button"
                disabled={!changed || busy}
                onClick={() => {
                  setTitle(element.title);
                  setDescription(element.description ?? "");
                  setProgress(element.progress);
                  setResourceIds(savedResources);
                }}
              >
                Reset
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {canEdit && (
        <div className="pp-row pp-wbs-actions">
          {onAddChild && !element.isWorkPackage && (
            <AddButtons busy={busy} onAdd={onAddChild} under={element.title} />
          )}
          {onCreateTasks && !element.isWorkPackage && (
            <button
              type="button"
              onClick={onCreateTasks}
              disabled={busy}
              title={`Create a task in a plan for each work package below '${element.title}'`}
            >
              Create tasks…
            </button>
          )}
          <button
            type="button"
            onClick={onLink}
            disabled={busy}
            title="Then click the element in the graph that depends on this one"
          >
            Link to…
          </button>
        </div>
      )}

      {element.isWorkPackage && (
        <WorkPackageTasksSection
          workPackage={element}
          elements={elements}
          dependencies={dependencies}
          canAdd={canEdit}
        />
      )}
      <section aria-label="Incoming dependencies">
        <h4>Incoming dependencies (predecessors)</h4>
        {rows(incoming, (d) => d.fromElementId)}
      </section>
      <section aria-label="Outgoing dependencies">
        <h4>Outgoing dependencies (successors)</h4>
        {rows(outgoing, (d) => d.toElementId)}
      </section>
      <ProductLinksSection
        key={element.id}
        projectId={element.projectId}
        target={{ wbsElementId: element.id }}
        disabled={busy || !canEdit}
      />
    </aside>
  );
}

/** "+ Work package" and "+ Summary": add a sub-element (of a summary element or the WBS). */
function AddButtons({
  busy,
  onAdd,
  under,
}: {
  busy: boolean;
  onAdd(isWorkPackage: boolean): void;
  under: string;
}) {
  return (
    <>
      <button
        type="button"
        onClick={() => onAdd(true)}
        disabled={busy}
        title={`Add a work package under '${under}' (it is in every WBS)`}
      >
        + Work package
      </button>
      <button
        type="button"
        onClick={() => onAdd(false)}
        disabled={busy}
        title={`Add a summary element under '${under}' (this WBS only)`}
      >
        + Summary
      </button>
    </>
  );
}

/**
 * The WBS project itself, selected in the graph: its name, number and
 * description, edited here like an element, and buttons to add top-level
 * elements or delete the WBS.
 */
export function WBSProjectForm({
  wbs,
  progress,
  canEdit,
  busy,
  onSave,
  onDelete,
  onAdd,
  onCreateTasks,
  onClose,
}: {
  wbs: WBSProject;
  /** Rolled up: the mean of the project's work packages. */
  progress: number | null;
  /** Without it the form only shows the data. */
  canEdit: boolean;
  busy: boolean;
  onSave(input: {
    name: string;
    projectNumber: number;
    description: string;
    isMaster: boolean;
  }): void;
  onDelete(): void;
  onAdd(isWorkPackage: boolean): void;
  /** Open the dialog that creates a task for each work package in a plan. */
  onCreateTasks?(): void;
  onClose(): void;
}) {
  const [name, setName] = useState(wbs.name);
  const [projectNumber, setProjectNumber] = useState(String(wbs.projectNumber));
  const [description, setDescription] = useState(wbs.description ?? "");
  const [isMaster, setIsMaster] = useState(wbs.isMaster);
  const number = Number.parseInt(projectNumber, 10);
  const numberError =
    Number.isInteger(number) && number > 0 && String(number) === projectNumber.trim()
      ? null
      : "Use a whole number above 0.";
  const changed =
    name !== wbs.name ||
    projectNumber !== String(wbs.projectNumber) ||
    isMaster !== wbs.isMaster ||
    description !== (wbs.description ?? "");
  const canSave = changed && name.trim() !== "" && !numberError && !busy;
  const save = () => {
    if (canSave) onSave({ name: name.trim(), projectNumber: number, description, isMaster });
  };

  return (
    <aside className="pp-wbs-form" aria-label="WBS">
      <header>
        <h3>
          <span className="pp-wbs-form-code">{wbs.projectNumber}</span> {wbs.name}
        </h3>
        <button type="button" className="pp-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <p className="pp-hint">WBS: one way of arranging the project's work packages.</p>
      <ProgressField
        name="wbsProgress"
        value={progress}
        onChange={() => undefined}
        rolledUp="The progress of a WBS is the mean of the project's work packages."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <fieldset className="pp-wbs-fieldset" disabled={busy || !canEdit}>
          <Field label="Title">
            <input name="wbsName" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Project number">
            <input
              name="wbsProjectNumber"
              type="number"
              min={1}
              step={1}
              value={projectNumber}
              onChange={(e) => setProjectNumber(e.target.value)}
            />
          </Field>
          {numberError && <p className="pp-error">{numberError}</p>}
          <Field label="Description">
            <textarea
              name="wbsDescription"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <label className="pp-check">
            <input
              type="checkbox"
              name="wbsIsMaster"
              checked={isMaster}
              // There is always one: it is replaced by choosing another.
              disabled={wbs.isMaster}
              onChange={(e) => setIsMaster(e.target.checked)}
            />
            Master WBS
          </label>
          <p className="pp-hint">
            {wbs.isMaster
              ? "Its codes name the work packages throughout the project. To change it, select another WBS as the master."
              : "The codes of the master WBS name the work packages throughout the project. Selecting this one replaces the current master."}
          </p>
          {canEdit && (
            <div className="pp-row">
              <button type="submit" className="pp-primary" disabled={!canSave}>
                Save
              </button>
              <button
                type="button"
                disabled={!changed || busy}
                onClick={() => {
                  setName(wbs.name);
                  setProjectNumber(String(wbs.projectNumber));
                  setDescription(wbs.description ?? "");
                  setIsMaster(wbs.isMaster);
                }}
              >
                Reset
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {canEdit && (
        <div className="pp-row pp-wbs-actions">
          <AddButtons busy={busy} onAdd={onAdd} under={wbs.name} />
          {onCreateTasks && (
            <button
              type="button"
              onClick={onCreateTasks}
              disabled={busy}
              title="Create a task in a plan for each work package of this WBS"
            >
              Create tasks…
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" className="pp-danger" onClick={onDelete} disabled={busy}>
            Delete WBS…
          </button>
        </div>
      )}
    </aside>
  );
}

/** One dependency: the element at its other end, its type and lag; changes are saved at once. */
function DependencyRow({
  dependency,
  other,
  canEdit,
  busy,
  onSelect,
  onUpdate,
  onRemove,
}: {
  dependency: WBSDependency;
  other: WBSNode | undefined;
  canEdit: boolean;
  busy: boolean;
  onSelect(id: string): void;
  onUpdate(patch: DependencyPatch): void;
  onRemove(): void;
}) {
  const name = elementName(other);
  return (
    <li>
      <div className="pp-row">
        <ElementLink element={other} onSelect={onSelect} />
        {canEdit && (
          <button
            type="button"
            className="pp-icon-button"
            aria-label={`Remove dependency: ${name}`}
            title="Remove dependency"
            disabled={busy}
            onClick={onRemove}
          >
            ×
          </button>
        )}
      </div>
      <DependencyFields
        dependency={dependency}
        name={name}
        busy={busy || !canEdit}
        onUpdate={onUpdate}
      />
    </li>
  );
}

const elementName = (element: WBSNode | undefined) =>
  element ? `${wbsCodeText(element)} ${element.title}` : "(deleted element)";

/** An element's code and title; selects it. */
function ElementLink({
  element,
  onSelect,
}: {
  element: WBSNode | undefined;
  onSelect(id: string): void;
}) {
  return (
    <button
      type="button"
      className="pp-link-button"
      disabled={!element}
      onClick={() => element && onSelect(element.id)}
      title="Show this element"
    >
      {elementName(element)}
    </button>
  );
}

/** A dependency's type, lag and lag unit, saved at once (the lag on blur or Enter). */
function DependencyFields({
  dependency,
  name,
  busy,
  onUpdate,
}: {
  dependency: WBSDependency;
  /** Names the fields for screen readers ("Type: 1.2 Design"). */
  name: string;
  busy: boolean;
  onUpdate(patch: DependencyPatch): void;
}) {
  const [lag, setLag] = useState(String(dependency.lagValue ?? 0));
  const unit = dependency.lagUnit ?? "d";
  const saveLag = () => {
    const value = Number(lag);
    if (lag.trim() === "" || !Number.isFinite(value)) setLag(String(dependency.lagValue ?? 0));
    else if (value !== (dependency.lagValue ?? 0)) onUpdate({ lagValue: value, lagUnit: unit });
  };
  return (
    <div className="pp-row pp-wbs-dep-fields">
      <select
        name="dependencyType"
        aria-label={`Type: ${name}`}
        title={TYPES.find((t) => t.value === dependency.linkType)?.text}
        value={dependency.linkType}
        disabled={busy}
        onChange={(e) => onUpdate({ linkType: e.target.value as WBSDependencyType })}
      >
        {TYPES.map((t) => (
          <option key={t.value} value={t.value} title={t.text}>
            {t.value}
          </option>
        ))}
      </select>
      <input
        name="dependencyLag"
        aria-label={`Lag: ${name}`}
        title="Lag (negative: lead)"
        className="pp-wbs-lag"
        type="number"
        step="any"
        value={lag}
        disabled={busy}
        onChange={(e) => setLag(e.target.value)}
        // Saved once, on blur: Enter blurs (the form is disabled while saving, which blurs too).
        onBlur={saveLag}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <select
        name="dependencyLagUnit"
        aria-label={`Lag unit: ${name}`}
        value={unit}
        disabled={busy}
        onChange={(e) => onUpdate({ lagUnit: e.target.value as WBSLagUnit })}
      >
        {UNITS.map((u) => (
          <option key={u.value} value={u.value}>
            {u.text}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Form for the dependencies selected in the graph (click an arrow or its label;
 * Ctrl+click adds): predecessor, successor, type and lag of one, and Delete.
 */
export function WBSDependencyForm({
  dependencies,
  elements,
  canEdit,
  busy,
  onSelectElement,
  onUpdate,
  onDelete,
  onClose,
}: {
  dependencies: WBSDependency[];
  elements: WBSNode[];
  /** Without it the form only shows the data. */
  canEdit: boolean;
  busy: boolean;
  onSelectElement(id: string): void;
  onUpdate(dependency: WBSDependency, patch: DependencyPatch): void;
  onDelete(dependencies: WBSDependency[]): void;
  onClose(): void;
}) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const [only] = dependencies;
  const several = dependencies.length > 1;
  return (
    <aside className="pp-wbs-form" aria-label="Dependency">
      <header>
        <h3>{several ? `${dependencies.length} dependencies` : "Dependency"}</h3>
        <button type="button" className="pp-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      {several || !only ? (
        <ul className="pp-wbs-deps">
          {dependencies.map((d) => (
            <li key={d.id}>
              {elementName(byId.get(d.fromElementId))} → {elementName(byId.get(d.toElementId))}{" "}
              <span className="pp-hint">{d.linkType}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <p className="pp-hint">
            The successor follows the predecessor:{" "}
            {TYPES.find((t) => t.value === only.linkType)?.text}.
          </p>
          <dl className="pp-wbs-dep-ends">
            <dt>Predecessor</dt>
            <dd>
              <ElementLink element={byId.get(only.fromElementId)} onSelect={onSelectElement} />
            </dd>
            <dt>Successor</dt>
            <dd>
              <ElementLink element={byId.get(only.toElementId)} onSelect={onSelectElement} />
            </dd>
          </dl>
          <DependencyFields
            key={`${only.id}:${only.version}`}
            dependency={only}
            name={`${elementName(byId.get(only.fromElementId))} to ${elementName(byId.get(only.toElementId))}`}
            busy={busy || !canEdit}
            onUpdate={(patch) => onUpdate(only, patch)}
          />
        </>
      )}
      {canEdit && (
        <div className="pp-row pp-wbs-actions">
          <button
            type="button"
            className="pp-danger"
            disabled={busy || dependencies.length === 0}
            onClick={() => onDelete(dependencies)}
            title="Or press Delete in the graph"
          >
            {several ? `Delete ${dependencies.length} dependencies` : "Delete dependency"}
          </button>
        </div>
      )}
    </aside>
  );
}
