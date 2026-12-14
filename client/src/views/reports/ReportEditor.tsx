/**
 * Edit mode of a report: the available elements on the left, the report's own
 * on the right. Elements are dragged into the report and up and down in it
 * (own DndContext, so this does not mix with dragging tasks between panels).
 * Every change is saved at once, one after the other.
 */
import { type KeyboardEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  type ReportDefinition,
  type ReportElement,
  type ReportFormat,
  csvElementOf,
  isListElement,
} from "@planning/shared";
import { api } from "../../api/client";
import { ContentIcon } from "../../components/icons";
import { Empty, ErrorText, useAction } from "../../components/ui";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { useWorkspaceActions } from "../../workspace/panels";
import { moveTo } from "../project/metrics/metrics";
import { CommitInput } from "../../components/CommitInput";
import { ElementSettings } from "./ElementSettings";
import { ReportPreview, downloadReport } from "./reportOutput";
import {
  type ElementChoice,
  type ReportSources,
  defaultTitle,
  elementChoices,
  elementIcon,
  elementLabel,
  insertIndex,
  needsInput,
  placeElement,
} from "./elements";

/** Saves a report's changes in order. After a failed save the stored report is shown again. */
function useReportDraft(initial: ReportDefinition) {
  const [report, setReport] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const version = useRef(initial.version);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const round = useRef(0);

  const show = (r: ReportDefinition) => {
    latest.current = r;
    setReport(r);
  };
  const change = (values: Partial<Pick<ReportDefinition, "name" | "elements">>) => {
    const next = { ...latest.current, ...values };
    show(next);
    const mine = round.current;
    queue.current = queue.current.then(async () => {
      // An earlier change failed: this one was made on top of it.
      if (mine !== round.current) return;
      try {
        const saved = await api.reports.update(next.id, {
          version: version.current,
          name: next.name,
          elements: next.elements,
        });
        version.current = saved.version;
        setError(null);
      } catch (err) {
        round.current++;
        setError(err instanceof Error ? err.message : String(err));
        const stored = await api.reports.get(next.id).catch(() => null);
        if (stored) {
          version.current = stored.version;
          show(stored);
        }
      }
    });
  };
  return { report, error, change, latest, saved: () => queue.current };
}

const CANVAS = "report-elements";

export function ReportEditor({ initial, onClose }: { initial: ReportDefinition; onClose(): void }) {
  const { project, plans } = useProject();
  const { wbsProjects, activityNetworks, productViews, organizations } = useWorkspaceActions();
  const { data: timelines } = useLive(
    () => api.timelines.list(project.id),
    (c) => c.entityType === "timeline",
    [project.id],
  );
  const sources: ReportSources = {
    plans,
    wbsProjects,
    activityNetworks,
    productViews,
    organizations,
    timelines: timelines ?? [],
  };
  const { report, error: saveError, change, latest, saved } = useReportDraft(initial);
  const { busy, error, run } = useAction();
  const [preview, setPreview] = useState<string | null>(null);
  const previewOpen = useRef(false);

  const refreshPreview = async () => {
    await saved();
    const blob = await api.reports.run(report.id, { format: "html" });
    const html = await blob.text();
    // Not when it was closed in the meantime.
    if (previewOpen.current) setPreview(html);
  };
  /** Change the report; an open preview follows. */
  const update = (values: Parameters<typeof change>[0]) => {
    change(values);
    if (previewOpen.current) void run(refreshPreview);
  };
  const setElements = (make: (elements: ReportElement[]) => ReportElement[]) =>
    update({ elements: make(latest.current.elements) });
  /** The element just added. */
  const added = useRef<string | null>(null);
  const add = (choice: ElementChoice, index = latest.current.elements.length) => {
    const element = choice.create(crypto.randomUUID());
    added.current = element.id;
    setElements((list) => placeElement(list, element, index));
  };

  const exportAs = (format: ReportFormat, element?: ReportElement) =>
    void run(async () => {
      await saved();
      await downloadReport(
        latest.current,
        format,
        element && { id: element.id, title: titleOf(element) },
      );
    });
  const titleOf = (e: ReportElement) => elementLabel(e, sources);

  // ---- dragging
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const canvas = useRef<HTMLElement | null>(null);
  const pointerY = useRef(0);
  const [dragged, setDragged] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const indexAt = () =>
    insertIndex(
      [...(canvas.current?.querySelectorAll(".pp-report-element") ?? [])].map((el) => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      }),
      pointerY.current,
    );
  // Only the report as a whole takes drops; the place in it follows from the pointer.
  const detect: CollisionDetection = (args) => {
    if (args.pointerCoordinates) pointerY.current = args.pointerCoordinates.y;
    return pointerWithin(args);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    setDropAt(null);
    if (!over) return;
    const data = active.data.current as DragData;
    if ("choice" in data) add(data.choice, indexAt());
    else setElements((list) => placeElement(list, data.element, indexAt()));
  };

  return (
    <div className="pp-report-editor">
      <div className="pp-toolbar">
        <button type="button" onClick={() => void saved().then(onClose)}>
          ← Reports
        </button>
        <CommitInput
          name="reportName"
          aria-label="Report name"
          className="pp-title-input"
          value={report.name}
          required
          onCommit={(name) => update({ name: name.trim() })}
        />
        <button
          type="button"
          aria-pressed={preview !== null}
          disabled={busy && preview === null}
          onClick={() => {
            previewOpen.current = preview === null;
            if (preview === null) void run(refreshPreview);
            else setPreview(null);
          }}
        >
          Preview
        </button>
        <button type="button" disabled={busy} onClick={() => exportAs("pdf")}>
          PDF
        </button>
        {csvElementOf(report) && (
          <button type="button" disabled={busy} onClick={() => exportAs("csv")}>
            CSV
          </button>
        )}
      </div>
      <ErrorText error={saveError ?? error} />
      <DndContext
        sensors={sensors}
        collisionDetection={detect}
        onDragStart={({ active }) => setDragged((active.data.current as DragData).label)}
        onDragMove={({ over }) => setDropAt(over ? indexAt() : null)}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDragged(null);
          setDropAt(null);
        }}
      >
        <div className="pp-report-columns">
          <aside className="pp-report-palette" aria-label="Available elements">
            <p className="pp-hint">Drag an element into the report, or click it to add it last.</p>
            {elementChoices(sources).map((g) => (
              <section key={g.title} aria-label={g.title}>
                <h3>{g.title}</h3>
                {g.choices.map((c) => (
                  <Choice key={c.key} choice={c} onAdd={() => add(c)} />
                ))}
              </section>
            ))}
          </aside>
          <Canvas elementRef={canvas} active={dropAt !== null}>
            {report.elements.length === 0 && dropAt === null && (
              <Empty>The report is empty. Drag elements here.</Empty>
            )}
            {report.elements.map((e, i) => (
              <ElementCard
                key={e.id}
                element={e}
                title={titleOf(e)}
                openAtFirst={needsInput(e) && added.current === e.id}
                dropBefore={dropAt === i}
                onMove={(by) => setElements((list) => moveTo(list, i, i + by))}
                onRemove={() => setElements((list) => list.filter((x) => x.id !== e.id))}
                onCsv={isListElement(e) ? () => exportAs("csv", e) : undefined}
              >
                <ElementSettings
                  element={e}
                  defaultTitle={defaultTitle(e, sources)}
                  sources={sources}
                  onChange={(changed) =>
                    setElements((list) => list.map((x) => (x.id === e.id ? changed : x)))
                  }
                />
              </ElementCard>
            ))}
            {dropAt === report.elements.length && <div className="pp-report-drop" />}
          </Canvas>
        </div>
        {/* In the body: the panel would clip it. */}
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {dragged && <div className="pp-drag-chip">{dragged}</div>}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
      {preview !== null && <ReportPreview html={preview} />}
    </div>
  );
}

type DragData = { label: string } & ({ choice: ElementChoice } | { element: ReportElement });

/** An available element: dragged into the report, or added last with a click. */
function Choice({ choice, onAdd }: { choice: ElementChoice; onAdd(): void }) {
  const data: DragData = { label: choice.label, choice };
  const { setNodeRef, listeners } = useDraggable({ id: choice.key, data });
  return (
    <button
      ref={setNodeRef}
      type="button"
      className="pp-report-choice"
      {...listeners}
      onClick={onAdd}
    >
      <ContentIcon kind={choice.icon} />
      {choice.label}
    </button>
  );
}

function Canvas({
  elementRef,
  active,
  children,
}: {
  elementRef: React.RefObject<HTMLElement | null>;
  active: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: CANVAS });
  return (
    <section
      ref={(el) => {
        elementRef.current = el;
        setNodeRef(el);
      }}
      className={active ? "pp-report-canvas pp-report-canvas-over" : "pp-report-canvas"}
      aria-label="Report content"
    >
      {children}
    </section>
  );
}

function ElementCard({
  element,
  title,
  openAtFirst,
  dropBefore,
  onMove,
  onRemove,
  onCsv,
  children,
}: {
  element: ReportElement;
  title: string;
  /** Show the settings when the element appears. */
  openAtFirst: boolean;
  /** A drop now would go before this element. */
  dropBefore: boolean;
  onMove(by: -1 | 1): void;
  onRemove(): void;
  onCsv: (() => void) | undefined;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(openAtFirst);
  const data: DragData = { label: title, element };
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `element:${element.id}`, data });
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    onMove(by);
  };
  return (
    <>
      {dropBefore && <div className="pp-report-drop" />}
      <article
        ref={setNodeRef}
        className={isDragging ? "pp-report-element pp-report-dragging" : "pp-report-element"}
        aria-label={title}
      >
        <header>
          <button
            type="button"
            className="pp-report-handle"
            {...listeners}
            title="Drag to move the element, or use the up and down arrow keys"
            onKeyDown={onKeyDown}
          >
            <span aria-hidden>⠿</span>
            <ContentIcon kind={elementIcon(element)} />
            {title}
          </button>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            Settings
          </button>
          {onCsv && (
            <button type="button" title="Export this list as CSV" onClick={onCsv}>
              CSV
            </button>
          )}
          <button
            type="button"
            className="pp-report-remove"
            aria-label={`Remove ${title}`}
            title="Remove from the report"
            onClick={onRemove}
          >
            ×
          </button>
        </header>
        {open && children}
      </article>
    </>
  );
}
