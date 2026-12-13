/** The Reports panel: the project's saved reports, and the one being edited. */
import { useState } from "react";
import { type ReportDefinition, type ReportFormat, csvElementOf } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, Empty, ErrorText, Field, useAction } from "../../components/ui";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { ReportEditor } from "./ReportEditor";
import { ReportPreview, downloadReport } from "./reportOutput";
import "./reports.css";

export function ReportsView() {
  const { project } = useProject();
  const { data: reports, reload } = useLive(
    () => api.reports.list(project.id),
    (c) => c.projectId === project.id && c.entityType === "reportDefinition",
    [project.id],
  );
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ReportDefinition | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  const edit = (r: ReportDefinition) => {
    setPreview(null);
    setCreating(false);
    setEditing(r);
  };
  const exportAs = (r: ReportDefinition, format: ReportFormat) =>
    void run(() => downloadReport(r, format));

  if (editing)
    return (
      <div className="pp-panel pp-scroll">
        <ReportEditor
          key={editing.id}
          initial={editing}
          onClose={() => {
            setEditing(null);
            void reload();
          }}
        />
      </div>
    );

  return (
    <div className="pp-panel pp-scroll">
      <div className="pp-toolbar">
        <button type="button" className="pp-primary" onClick={() => setCreating(true)}>
          + Report
        </button>
      </div>
      {creating && (
        <NewReportDialog
          projectId={project.id}
          onClose={() => setCreating(false)}
          onCreated={edit}
        />
      )}
      <ErrorText error={error} />
      {reports?.length === 0 && <Empty>No reports yet.</Empty>}
      <ul className="pp-cards">
        {reports?.map((r) => (
          <li key={r.id} className="pp-card">
            <header>
              <strong>{r.name}</strong>
              <span className="pp-hint">
                {r.elements.length === 1 ? "1 element" : `${r.elements.length} elements`}
              </span>
            </header>
            <div className="pp-row">
              <button type="button" onClick={() => edit(r)}>
                Edit
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const blob = await api.reports.run(r.id, { format: "html" });
                    setPreview(await blob.text());
                  })
                }
              >
                Preview
              </button>
              <button type="button" disabled={busy} onClick={() => exportAs(r, "pdf")}>
                PDF
              </button>
              {csvElementOf(r) && (
                <button type="button" disabled={busy} onClick={() => exportAs(r, "csv")}>
                  CSV
                </button>
              )}
              <span className="pp-spacer" />
              <button
                type="button"
                className="pp-danger"
                onClick={() =>
                  window.confirm(`Delete report '${r.name}'?`) &&
                  void run(() => api.reports.delete(r.id)).then(reload)
                }
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
      {preview !== null && <ReportPreview html={preview} />}
    </div>
  );
}

/** A new report has a name; its content is added in edit mode, which opens next. */
function NewReportDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose(): void;
  onCreated(report: ReportDefinition): void;
}) {
  const [name, setName] = useState("");
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "";
  const create = () => {
    if (valid && !busy)
      void run(async () => onCreated(await api.reports.create(projectId, name.trim())));
  };
  return (
    <Dialog
      title="New report"
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={create} disabled={busy || !valid}>
            Create
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Field label="Report name">
          <input
            name="newReportName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </Field>
        <p className="pp-hint">You add its content in the next step.</p>
        <ErrorText error={error} />
      </form>
    </Dialog>
  );
}
