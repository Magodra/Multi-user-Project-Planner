/**
 * Create a WBS project, or edit/delete an existing one (Project panel: Edit).
 * The project number is set when creating; afterwards it is changed in the
 * WBS panel's form.
 */
import { useState } from "react";
import type { WBSProject } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export interface Props {
  /** The WBS project to edit; null to create a new one. */
  wbs: WBSProject | null;
  projectId: string;
  /** Suggested project number for a new WBS project. */
  nextNumber?: number;
  onClose(): void;
  /** After a save (with the saved WBS project) or a delete (null). */
  onChanged(saved: WBSProject | null): void;
}

export function WBSProjectDialog({ wbs, projectId, nextNumber = 1, onClose, onChanged }: Props) {
  const [name, setName] = useState(wbs?.name ?? "");
  const [description, setDescription] = useState(wbs?.description ?? "");
  const [projectNumber, setProjectNumber] = useState(String(wbs?.projectNumber ?? nextNumber));
  const { busy, error, setError, run } = useAction();

  const number = Number.parseInt(projectNumber, 10);
  const valid = name.trim() !== "" && Number.isInteger(number) && number > 0;

  const save = () => {
    if (!valid) {
      setError("Title and a positive project number are required.");
      return;
    }
    void run(async () => {
      const saved = wbs
        ? await api.wbs.updateProject(wbs.id, {
            name: name.trim(),
            description,
            version: wbs.version,
          })
        : await api.wbs.createProject(projectId, {
            name: name.trim(),
            description,
            projectNumber: number,
          });
      onChanged(saved);
    });
  };
  const remove = () => {
    if (!wbs) return;
    if (
      !window.confirm(`Delete the WBS '${wbs.name}' with all its elements? This cannot be undone.`)
    )
      return;
    void run(async () => {
      await api.wbs.deleteProject(wbs.id);
      onChanged(null);
    });
  };

  return (
    <Dialog
      title={wbs ? "Edit WBS" : "New WBS"}
      onClose={onClose}
      footer={
        <>
          {wbs && (
            <button type="button" className="pp-danger" onClick={remove} disabled={busy}>
              Delete WBS
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {wbs ? "Save" : "Create"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Title">
          <input
            name="wbsName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Phase 1"
            autoFocus
          />
        </Field>
        {!wbs && (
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
        )}
        <Field label="Description">
          <textarea
            name="wbsDescription"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
