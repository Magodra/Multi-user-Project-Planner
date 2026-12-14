/**
 * Metrics of the project, below the structure tree: widgets the user adds,
 * removes, widens and drags into place. The layout is saved with the workspace
 * (per user and project). The widgets have their own DndContext, so they do
 * not mix with dragging tasks between panels.
 */
import type { KeyboardEvent, ReactNode } from "react";
import {
  type CollisionDetection,
  DndContext,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  METRIC_RANGES,
  METRIC_TITLES,
  METRIC_WIDGET_KINDS,
  type MetricPoint,
  type MetricRange,
  type MetricWidget,
  type MetricWidgetKind,
  type ProjectMetrics,
} from "@planning/shared";
import { api } from "../../../api/client";
import { Empty, ErrorText } from "../../../components/ui";
import { useLive, useProject } from "../../../workspace/ProjectContext";
import { TopMenu } from "../../../workspace/TopMenu";
import { useWorkspaceActions } from "../../../workspace/panels";
import { SizeChart } from "./SizeChart";
import { moveTo } from "./metrics";
import "./metrics.css";

export const RANGE_LABELS: Record<MetricRange, string> = {
  month: "Last 30 days",
  quarter: "Last 3 months",
  year: "Last year",
  all: "All time",
};

interface Graph {
  unit: string;
  history(m: ProjectMetrics): MetricPoint[];
  /** Some of them, as a green line. */
  part?: { label: string; history(m: ProjectMetrics): MetricPoint[] };
}

/** The widgets with a graph: what they count. */
const GRAPHS: Partial<Record<MetricWidgetKind, Graph>> = {
  wbsSize: {
    unit: "work package",
    history: (m) => m.workPackageHistory,
    part: { label: "completed", history: (m) => m.completedWorkPackageHistory },
  },
  taskSize: {
    unit: "task",
    history: (m) => m.taskHistory,
    part: { label: "completed", history: (m) => m.completedTaskHistory },
  },
  productSize: {
    unit: "product",
    history: (m) => m.productHistory,
    part: { label: "completed", history: (m) => m.completedProductHistory },
  },
  resourceSize: {
    unit: "position",
    history: (m) => m.positionHistory,
    part: { label: "with a resource", history: (m) => m.heldPositionHistory },
  },
};

/** Live changes that can change the numbers (also updates: progress, holders). */
const COUNTED = new Set<string>([
  "task",
  "plan",
  "wbsElement",
  "product",
  "organization",
  "orgPosition",
]);

/** The widget under the pointer, whatever the size of the dragged one; else the nearest. */
const underPointer: CollisionDetection = (args) => {
  const hit = pointerWithin(args);
  return hit.length > 0 ? hit : closestCenter(args);
};

export function MetricsArea() {
  const { project } = useProject();
  const { metricWidgets: widgets, setMetricWidgets } = useWorkspaceActions();
  const { data, error } = useLive(
    () => api.projects.metrics(project.id),
    (c) => c.projectId === project.id && COUNTED.has(c.entityType),
    [project.id],
  );
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const indexOf = (kind: unknown) => widgets.findIndex((w) => w.kind === kind);
  const missing = METRIC_WIDGET_KINDS.filter((kind) => indexOf(kind) < 0);
  const change = (kind: MetricWidgetKind, values: Partial<MetricWidget>) =>
    setMetricWidgets(widgets.map((w) => (w.kind === kind ? { ...w, ...values } : w)));

  return (
    <section className="pp-metrics" aria-label="Metrics">
      {missing.length > 0 && (
        <div className="pp-toolbar">
          <TopMenu label="+ Widget">
            {missing.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setMetricWidgets([...widgets, { kind, wide: false, range: "all" }])}
              >
                {METRIC_TITLES[kind]}
              </button>
            ))}
          </TopMenu>
        </div>
      )}
      <ErrorText error={error} />
      {widgets.length === 0 && <Empty>No widgets. Add one with “+ Widget”.</Empty>}
      <DndContext
        sensors={sensors}
        collisionDetection={underPointer}
        onDragEnd={({ active, over }) => {
          if (over && over.id !== active.id)
            setMetricWidgets(moveTo(widgets, indexOf(active.id), indexOf(over.id)));
        }}
      >
        <div className="pp-widgets">
          {widgets.map((widget, i) => (
            <Widget
              key={widget.kind}
              widget={widget}
              index={i}
              onMove={(by) => setMetricWidgets(moveTo(widgets, i, i + by))}
              onChange={(values) => change(widget.kind, values)}
              onRemove={() => setMetricWidgets(widgets.filter((w) => w.kind !== widget.kind))}
            >
              {data && <WidgetContent widget={widget} metrics={data} />}
            </Widget>
          ))}
        </div>
      </DndContext>
    </section>
  );
}

function WidgetContent({ widget, metrics }: { widget: MetricWidget; metrics: ProjectMetrics }) {
  const graph = GRAPHS[widget.kind];
  if (graph) {
    const history = graph.history(metrics);
    return history.length > 0 ? (
      <SizeChart
        history={history}
        range={widget.range}
        unit={graph.unit}
        {...(graph.part && {
          part: { label: graph.part.label, history: graph.part.history(metrics) },
        })}
      />
    ) : (
      <Empty>No {graph.unit}s yet.</Empty>
    );
  }
  return (
    <dl className="pp-stats">
      <Stat label="Tasks" value={metrics.tasks} />
      <Stat label="Work packages" value={metrics.workPackages} />
      <Stat label="Products" value={metrics.products} />
      <Stat label="Positions" value={metrics.positions} />
    </dl>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value.toLocaleString()}</dd>
    </div>
  );
}

const MOVE_KEYS: Record<string, -1 | 1 | undefined> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

/** A widget's frame. It is dragged by its title; dropped on another, it takes that one's place. */
function Widget({
  widget,
  index,
  onMove,
  onChange,
  onRemove,
  children,
}: {
  widget: MetricWidget;
  index: number;
  onMove(by: -1 | 1): void;
  onChange(values: Partial<MetricWidget>): void;
  onRemove(): void;
  children: ReactNode;
}) {
  const { kind, wide, range } = widget;
  const title = METRIC_TITLES[kind];
  const drag = useDraggable({ id: kind, data: { index } });
  const drop = useDroppable({ id: kind });
  const from = drop.active?.data.current?.index as number | undefined;
  const target = drop.isOver && from !== undefined && from !== index;
  const onKeyDown = (e: KeyboardEvent) => {
    const by = MOVE_KEYS[e.key];
    if (!by) return;
    e.preventDefault();
    onMove(by);
  };
  const classes = [
    "pp-widget",
    wide && "pp-widget-wide",
    drag.isDragging && "pp-widget-dragging",
    target && (from < index ? "pp-widget-drop-after" : "pp-widget-drop-before"),
  ];
  return (
    <section
      ref={(el) => {
        drag.setNodeRef(el);
        drop.setNodeRef(el);
      }}
      className={classes.filter(Boolean).join(" ")}
      aria-label={title}
      style={
        drag.transform
          ? { transform: `translate(${drag.transform.x}px, ${drag.transform.y}px)` }
          : undefined
      }
    >
      <header>
        <h3>
          <button
            type="button"
            className="pp-widget-handle"
            {...drag.listeners}
            title="Drag to move the widget, or use the arrow keys"
            onKeyDown={onKeyDown}
          >
            <span aria-hidden>⠿</span> {title}
          </button>
        </h3>
        {GRAPHS[kind] && (
          <select
            name={`${kind}Range`}
            aria-label={`Period of ${title}`}
            value={range}
            onChange={(e) => onChange({ range: e.target.value as MetricRange })}
          >
            {METRIC_RANGES.map((r) => (
              <option key={r} value={r}>
                {RANGE_LABELS[r]}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="pp-widget-button"
          aria-pressed={wide}
          aria-label={`Wide ${title}`}
          title={wide ? "Make the widget narrower" : "Make the widget wider"}
          onClick={() => onChange({ wide: !wide })}
        >
          ↔
        </button>
        <button
          type="button"
          className="pp-widget-button"
          aria-label={`Remove ${title}`}
          title="Remove the widget (add it again with “+ Widget”)"
          onClick={onRemove}
        >
          ×
        </button>
      </header>
      {children}
    </section>
  );
}
