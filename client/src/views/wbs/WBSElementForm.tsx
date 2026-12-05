/**
 * Form right of a WBS or Activity Network graph: edit the selected element and
 * its dependencies. Structure changes (add, move, indent, delete) are made in
 * the graph, from the node's menu.
 */
import { useEffect, useRef, useState } from "react";
import type {
  UpdateWBSDependencyInput,
  WBSDependency,
  WBSDependencyType,
  WBSNode,
  WBSLagUnit,
} from "@planning/shared";
import { Field } from "../../components/ui";
import { childrenOf } from "./wbsGraph";

const CODE_PATTERN = /^[A-Za-z0-9._-]+$/;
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

export function WBSElementForm({
  element,
  elements,
  dependencies,
  busy,
  onSave,
  onClose,
  onSelectElement,
  onLink,
  onUpdateDependency,
  onRemoveDependency,
  focusTitle = false,
  onFocused,
}: {
  element: WBSNode;
  elements: WBSNode[];
  /** Dependencies of the element's WBS (the form shows the element's own). */
  dependencies: WBSDependency[];
  busy: boolean;
  onSave(input: { title: string; code: string; description: string }): void;
  onClose(): void;
  /** Show another element (the other end of a dependency). */
  onSelectElement(id: string): void;
  /** Start linking: the next element clicked in the graph depends on this one. */
  onLink(): void;
  onUpdateDependency(dependency: WBSDependency, patch: DependencyPatch): void;
  onRemoveDependency(dependency: WBSDependency): void;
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
  const [code, setCode] = useState(element.code);
  const [description, setDescription] = useState(element.description ?? "");

  const codeTaken = childrenOf(elements, element.parentId ?? null).some(
    (e) => e.id !== element.id && e.code === code.trim(),
  );
  const codeError = !CODE_PATTERN.test(code.trim())
    ? "Use letters, digits, dots, dashes and underscores."
    : codeTaken
      ? "Another element at this level has this code."
      : null;
  const changed =
    title !== element.title || code !== element.code || description !== (element.description ?? "");
  const canSave = changed && title.trim() !== "" && !codeError && !busy;
  const save = () => {
    if (canSave) onSave({ title: title.trim(), code: code.trim(), description });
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
          <span className="pp-wbs-form-code">{element.calculatedWBSCode}</span> {element.title}
        </h3>
        <button type="button" className="pp-icon-button" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>
      <p className="pp-hint">
        {element.isWorkPackage
          ? "Work package: in every WBS and activity network of the project. Title and description are shared; the code is this WBS's."
          : "Summary element: in this WBS only."}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {/* Disabled while a change is saved: the form is redrawn with the saved element. */}
        <fieldset className="pp-wbs-fieldset" disabled={busy}>
          <Field label="Title">
            <input
              ref={titleRef}
              name="wbsElementTitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Code">
            <input name="wbsElementCode" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          {code.trim() !== "" && codeError && <p className="pp-error">{codeError}</p>}
          <Field label="Description">
            <textarea
              name="wbsElementDescription"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Field>
          <div className="pp-row">
            <button type="submit" className="pp-primary" disabled={!canSave}>
              Save
            </button>
            <button
              type="button"
              disabled={!changed || busy}
              onClick={() => {
                setTitle(element.title);
                setCode(element.code);
                setDescription(element.description ?? "");
              }}
            >
              Reset
            </button>
          </div>
        </fieldset>
      </form>

      <section aria-label="Incoming dependencies">
        <h4>Incoming dependencies (predecessors)</h4>
        {rows(incoming, (d) => d.fromElementId)}
      </section>
      <section aria-label="Outgoing dependencies">
        <h4>Outgoing dependencies (successors)</h4>
        {rows(outgoing, (d) => d.toElementId)}
      </section>
      <div className="pp-row pp-wbs-actions">
        <button
          type="button"
          onClick={onLink}
          disabled={busy}
          title="Then click the element in the graph that depends on this one"
        >
          Link to…
        </button>
      </div>
    </aside>
  );
}

/** One dependency: the element at its other end, its type and lag; changes are saved at once. */
function DependencyRow({
  dependency,
  other,
  busy,
  onSelect,
  onUpdate,
  onRemove,
}: {
  dependency: WBSDependency;
  other: WBSNode | undefined;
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
      </div>
      <DependencyFields dependency={dependency} name={name} busy={busy} onUpdate={onUpdate} />
    </li>
  );
}

const elementName = (element: WBSNode | undefined) =>
  element ? `${element.calculatedWBSCode} ${element.title}` : "(deleted element)";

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
  busy,
  onSelectElement,
  onUpdate,
  onDelete,
  onClose,
}: {
  dependencies: WBSDependency[];
  elements: WBSNode[];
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
            busy={busy}
            onUpdate={(patch) => onUpdate(only, patch)}
          />
        </>
      )}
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
    </aside>
  );
}
