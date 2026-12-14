/** The settings of one report element. Every change is passed on at once (text when leaving the field). */
import { useEffect, useRef, useState } from "react";
import {
  type Baseline,
  CELL_NAMES,
  type CellName,
  type HeaderCells,
  type HeadingLevel,
  type ItemKind,
  METRIC_RANGES,
  type MetricRange,
  PAGE_SIZES,
  PICTURE_WIDTHS,
  type PageOrientation,
  type PageSetup,
  type PageSize,
  type PictureElement,
  type PlanElement,
  REPORT_VARIABLES,
  type ReportElement,
  type TaskListElement,
  fromDateInputValue,
  toDateInputValue,
} from "@planning/shared";
import { api } from "../../api/client";
import { CommitInput } from "../../components/CommitInput";
import { ErrorText, Field, useAction } from "../../components/ui";
import { RANGE_LABELS } from "../project/metrics/MetricsArea";
import type { ReportSources } from "./elements";
import { reportPictureFrom } from "./reportPicture";

/** A text of several lines that is reported when the user leaves it. */
function CommitTextarea({
  value,
  onCommit,
  ...rest
}: {
  value: string;
  onCommit(value: string): void;
  name: string;
  rows: number;
  maxLength: number;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      {...rest}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text !== value && onCommit(text)}
    />
  );
}

const CELL_LABELS: Record<CellName, string> = { left: "Left", center: "Center", right: "Right" };

const KINDS: { kind: ItemKind; label: string }[] = [
  { kind: "task", label: "Tasks" },
  { kind: "milestone", label: "Milestones" },
  { kind: "activity", label: "Activities" },
];

const toggle = <T,>(list: T[], value: T): T[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export function ElementSettings({
  element: e,
  defaultTitle,
  sources,
  onChange,
}: {
  element: ReportElement;
  defaultTitle: string;
  sources: ReportSources;
  onChange(element: ReportElement): void;
}) {
  // Names are unique per element: several of one kind can be in a report.
  const name = (field: string) => `${field}-${e.id}`;
  const hasHeading =
    e.kind !== "pageBreak" && e.kind !== "headerFooter" && e.kind !== "noFrontPage";
  return (
    <div className="pp-report-settings">
      <div className="pp-row">
        {hasHeading && (
          <Field label="Heading">
            <CommitInput
              name={name("heading")}
              value={e.title}
              placeholder={defaultTitle || "No heading"}
              onCommit={(title) => onChange({ ...e, title })}
            />
          </Field>
        )}
        {e.kind === "plan" && (
          <SourceField
            label="Plan"
            name={name("plan")}
            value={e.planId}
            sources={sources.plans}
            // The baselines belong to the plan.
            onChange={(planId) => onChange({ ...e, planId, baselineIds: [] })}
          />
        )}
        {(e.kind === "wbsGraph" || e.kind === "wbsList" || e.kind === "workPackages") && (
          <SourceField
            label="WBS"
            name={name("wbs")}
            value={e.wbsProjectId}
            sources={sources.wbsProjects}
            onChange={(wbsProjectId) => onChange({ ...e, wbsProjectId })}
          />
        )}
        {e.kind === "timeline" && (
          <SourceField
            label="Timeline"
            name={name("timeline")}
            value={e.timelineId}
            sources={sources.timelines}
            onChange={(timelineId) => onChange({ ...e, timelineId })}
          />
        )}
        {(e.kind === "orgChart" || e.kind === "orgList") && (
          <SourceField
            label="Organization"
            name={name("organization")}
            value={e.organizationId}
            sources={sources.organizations}
            onChange={(organizationId) => onChange({ ...e, organizationId })}
          />
        )}
        {e.kind === "activityNetwork" && (
          <SourceField
            label="Activity network"
            name={name("activityNetwork")}
            value={e.activityNetworkId}
            sources={sources.activityNetworks}
            onChange={(activityNetworkId) => onChange({ ...e, activityNetworkId })}
          />
        )}
        {e.kind === "heading" && (
          <LevelField
            label="Level"
            name={name("level")}
            value={e.level}
            labels={["1 (chapter)", "2", "3"]}
            onChange={(level) => onChange({ ...e, level })}
          />
        )}
        {e.kind === "index" && (
          <LevelField
            label="Show headings"
            name={name("levels")}
            value={e.levels}
            labels={["Level 1", "Levels 1 and 2", "All levels"]}
            onChange={(levels) => onChange({ ...e, levels })}
          />
        )}
        {(e.kind === "pageBreak" || e.kind === "headerFooter") && (
          <PageSetupFields
            name={name}
            setup={e}
            onChange={(setup) => onChange({ ...e, ...setup })}
          />
        )}
        {e.kind === "metric" && e.metric !== "statistics" && (
          <Field label="Period">
            <select
              name={name("period")}
              value={e.range}
              onChange={(ev) => onChange({ ...e, range: ev.target.value as MetricRange })}
            >
              {METRIC_RANGES.map((r) => (
                <option key={r} value={r}>
                  {RANGE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
        )}
        {e.kind === "taskList" && (
          <Field label="Plan">
            <select
              name={name("plan")}
              value={e.planId ?? ""}
              // The baselines belong to the plan.
              onChange={(ev) =>
                onChange({ ...e, planId: ev.target.value || null, baselineIds: [] })
              }
            >
              <option value="">All plans</option>
              {sources.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {(e.kind === "plan" || e.kind === "taskList") && (
          <>
            <Field label="From">
              <CommitInput
                name={name("from")}
                type="date"
                value={e.rangeStart ? toDateInputValue(e.rangeStart) : ""}
                onCommit={(v) => onChange({ ...e, rangeStart: v ? fromDateInputValue(v) : null })}
              />
            </Field>
            <Field label="To">
              <CommitInput
                name={name("to")}
                type="date"
                value={e.rangeEnd ? toDateInputValue(e.rangeEnd) : ""}
                onCommit={(v) => onChange({ ...e, rangeEnd: v ? fromDateInputValue(v) : null })}
              />
            </Field>
          </>
        )}
        {e.kind === "taskList" && (
          <Field label="Name contains">
            <CommitInput
              name={name("nameContains")}
              value={e.nameContains}
              onCommit={(nameContains) => onChange({ ...e, nameContains })}
            />
          </Field>
        )}
      </div>
      {e.kind === "text" && (
        <Field label="Text">
          <CommitTextarea
            name={name("text")}
            rows={6}
            maxLength={50_000}
            value={e.text}
            onCommit={(text) => onChange({ ...e, text })}
          />
        </Field>
      )}
      {e.kind === "picture" && <PictureSettings element={e} name={name} onChange={onChange} />}
      {e.kind === "orgChart" && (
        <CaptionField
          name={name("caption")}
          value={e.caption}
          onCommit={(caption) => onChange({ ...e, caption })}
        />
      )}
      {e.kind === "wbsGraph" && (
        <>
          <CaptionField
            name={name("caption")}
            value={e.caption}
            onCommit={(caption) => onChange({ ...e, caption })}
          />
          <label className="pp-check">
            <input
              type="checkbox"
              name={name("dependencies")}
              checked={e.dependencies}
              onChange={() => onChange({ ...e, dependencies: !e.dependencies })}
            />
            Dependencies between the elements
          </label>
        </>
      )}
      {e.kind === "pageBreak" && (
        <p className="pp-hint">
          Starts a new page in the PDF. The size and orientation count until another page break or
          header and footer changes them. The first page break, with no content before it, sets up
          the first page instead. Pages are A4 landscape to begin with.
        </p>
      )}
      {e.kind === "noFrontPage" && (
        <p className="pp-hint">
          The front page is made elsewhere: $page starts at 2 in the PDF, and $pages counts the
          front page too.
        </p>
      )}
      {e.kind === "index" && (
        <p className="pp-hint">
          The headings in the report, with their page numbers in the PDF. The headings of plans,
          lists and other elements are on level 2.
        </p>
      )}
      {e.kind === "headerFooter" && (
        <>
          {(["header", "footer"] as const).map((side) => (
            <AreaFields
              key={side}
              label={side === "header" ? "Header" : "Footer"}
              name={(cell) => name(`${side}-${cell}`)}
              cells={e[side]}
              onChange={(cells) => onChange({ ...e, [side]: cells })}
            />
          ))}
          <p className="pp-hint">
            Shown in the PDF, on all pages from the page break before this element (or the first
            page) until the next header and footer. The page size and orientation start on the same
            page, and count until another element changes them. Variables:{" "}
            {REPORT_VARIABLES.map((v, i) => (
              <span key={v.name}>
                {i > 0 && "; "}
                <code>${v.name}</code> = {v.text}
              </span>
            ))}
            .
          </p>
        </>
      )}
      {["text", "heading", "picture", "wbsGraph"].includes(e.kind) && (
        <p className="pp-hint">
          Variables:{" "}
          {REPORT_VARIABLES.filter((v) => "anywhere" in v).map((v, i) => (
            <span key={v.name}>
              {i > 0 && ", "}
              <code>${v.name}</code>
            </span>
          ))}
          .
        </p>
      )}
      {e.kind === "taskList" && (
        <div>
          {KINDS.map(({ kind, label }) => (
            <label key={kind} className="pp-check">
              <input
                type="checkbox"
                name={name(kind)}
                // No kinds chosen = every kind.
                checked={e.kinds.length === 0 || e.kinds.includes(kind)}
                onChange={() => {
                  const all = KINDS.map((k) => k.kind);
                  const kinds = toggle(e.kinds.length === 0 ? all : e.kinds, kind);
                  onChange({ ...e, kinds: kinds.length === all.length ? [] : kinds });
                }}
              />
              {label}
            </label>
          ))}
        </div>
      )}
      {(e.kind === "plan" || e.kind === "taskList") && e.planId && (
        <Baselines element={e} planId={e.planId} onChange={onChange} />
      )}
      {e.kind === "productList" && (
        <label className="pp-check">
          <input
            type="checkbox"
            name={name("configurations")}
            checked={e.configurations}
            onChange={() => onChange({ ...e, configurations: !e.configurations })}
          />
          Configuration identifiers, with their dates and uses
        </label>
      )}
    </div>
  );
}

/** Which plan, WBS, timeline or activity network the element shows. */
function SourceField({
  label,
  name,
  value,
  sources,
  onChange,
}: {
  label: string;
  name: string;
  value: string | null;
  sources: { id: string; name: string }[];
  onChange(id: string): void;
}) {
  return (
    <Field label={label}>
      <select name={name} value={value ?? ""} onChange={(ev) => onChange(ev.target.value)}>
        <option value="" disabled>
          {sources.length > 0 ? "Choose…" : "None in this project"}
        </option>
        {sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function LevelField({
  label,
  name,
  value,
  labels,
  onChange,
}: {
  label: string;
  name: string;
  value: HeadingLevel;
  labels: [string, string, string];
  onChange(level: HeadingLevel): void;
}) {
  return (
    <Field label={label}>
      <select
        name={name}
        value={value}
        onChange={(ev) => onChange(Number(ev.target.value) as HeadingLevel)}
      >
        {labels.map((text, i) => (
          <option key={text} value={i + 1}>
            {text}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** The page size and orientation from here on. */
function PageSetupFields({
  name,
  setup,
  onChange,
}: {
  name(field: string): string;
  setup: PageSetup;
  onChange(setup: Partial<PageSetup>): void;
}) {
  return (
    <>
      <Field label="Page size">
        <select
          name={name("size")}
          value={setup.size ?? ""}
          onChange={(ev) => onChange({ size: (ev.target.value || null) as PageSize | null })}
        >
          <option value="">As before</option>
          {Object.keys(PAGE_SIZES).map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Orientation">
        <select
          name={name("orientation")}
          value={setup.orientation ?? ""}
          onChange={(ev) =>
            onChange({ orientation: (ev.target.value || null) as PageOrientation | null })
          }
        >
          <option value="">As before</option>
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select>
      </Field>
    </>
  );
}

/** The left, center and right area of a page header or footer. */
function AreaFields({
  label,
  name,
  cells,
  onChange,
}: {
  label: string;
  name(cell: CellName): string;
  cells: HeaderCells;
  onChange(cells: HeaderCells): void;
}) {
  return (
    <fieldset className="pp-report-areas">
      <legend>{label}</legend>
      {CELL_NAMES.map((cell) => (
        <Field key={cell} label={CELL_LABELS[cell]}>
          <CommitTextarea
            name={name(cell)}
            rows={2}
            maxLength={500}
            value={cells[cell]}
            onCommit={(text) => onChange({ ...cells, [cell]: text })}
          />
        </Field>
      ))}
    </fieldset>
  );
}

/** The text below a picture or figure. */
function CaptionField(props: { name: string; value: string; onCommit(caption: string): void }) {
  return (
    <Field label="Caption">
      <CommitInput {...props} maxLength={500} placeholder="No caption" />
    </Field>
  );
}

function PictureSettings({
  element: e,
  name,
  onChange,
}: {
  element: PictureElement;
  name(field: string): string;
  onChange(element: ReportElement): void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();
  return (
    <>
      <div className="pp-row">
        {e.image && <img className="pp-report-thumbnail" src={e.image} alt="Chosen picture" />}
        <input
          ref={file}
          type="file"
          name={name("picture")}
          aria-label="Picture file"
          accept="image/*"
          hidden
          onChange={(ev) => {
            const chosen = ev.target.files?.[0];
            ev.target.value = ""; // the same file can be chosen again
            if (chosen)
              void run(async () => onChange({ ...e, image: await reportPictureFrom(chosen) }));
          }}
        />
        <button type="button" disabled={busy} onClick={() => file.current?.click()}>
          {e.image ? "Change picture…" : "Choose picture…"}
        </button>
        <Field label="Width">
          <select
            name={name("width")}
            value={e.width}
            onChange={(ev) =>
              onChange({ ...e, width: Number(ev.target.value) as PictureElement["width"] })
            }
          >
            {PICTURE_WIDTHS.map((w) => (
              <option key={w} value={w}>
                {w === 100 ? "Full width" : `${w}%`}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Position">
          <select
            name={name("align")}
            value={e.align}
            onChange={(ev) => onChange({ ...e, align: ev.target.value as CellName })}
          >
            {CELL_NAMES.map((cell) => (
              <option key={cell} value={cell}>
                {CELL_LABELS[cell]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <CaptionField
        name={name("caption")}
        value={e.caption}
        onCommit={(caption) => onChange({ ...e, caption })}
      />
      <ErrorText error={error} />
    </>
  );
}

/** The plan's baselines to compare with. */
function Baselines({
  element: e,
  planId,
  onChange,
}: {
  element: PlanElement | TaskListElement;
  planId: string;
  onChange(element: ReportElement): void;
}) {
  const [baselines, setBaselines] = useState<Baseline[]>([]);
  useEffect(() => {
    let live = true;
    api.baselines.list(planId).then(
      (list) => live && setBaselines(list),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [planId]);
  if (baselines.length === 0) return null;
  return (
    <div role="group" aria-label="Compare with baselines">
      <span className="pp-hint">Compare with: </span>
      {baselines.map((b) => (
        <label key={b.id} className="pp-check">
          <input
            type="checkbox"
            name={`baseline-${b.id}-${e.id}`}
            checked={e.baselineIds.includes(b.id)}
            onChange={() => onChange({ ...e, baselineIds: toggle(e.baselineIds, b.id) })}
          />
          {b.name}
        </label>
      ))}
    </div>
  );
}
