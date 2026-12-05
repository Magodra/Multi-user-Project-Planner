/** Create an activity network (top bar: Activity networks → + New activity network…). */
import { useState } from "react";
import type { ActivityNetwork, WBSProject } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export function ActivityNetworkDialog({
  projectId,
  wbsProjects,
  onClose,
  onCreated,
}: {
  projectId: string;
  wbsProjects: WBSProject[];
  onClose(): void;
  onCreated(network: ActivityNetwork): void;
}) {
  const [name, setName] = useState("");
  const [wbsProjectId, setWbsProjectId] = useState(
    wbsProjects.length === 1 ? wbsProjects[0]!.id : "",
  );
  const [description, setDescription] = useState("");
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "";

  const create = () => {
    if (!valid || busy) return;
    void run(async () => {
      onCreated(
        await api.activityNetworks.create(projectId, {
          name: name.trim(),
          description,
          wbsProjectId: wbsProjectId || null,
        }),
      );
    });
  };

  return (
    <Dialog
      title="New activity network"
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
        <Field label="Name">
          <input
            name="networkName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Delivery network"
            autoFocus
          />
        </Field>
        <Field label="Work packages from">
          <select
            name="networkWbsProjectId"
            value={wbsProjectId}
            onChange={(e) => setWbsProjectId(e.target.value)}
          >
            <option value="">All WBS of the project</option>
            {wbsProjects.map((w) => (
              <option key={w.id} value={w.id}>
                {w.projectNumber} {w.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Description">
          <textarea
            name="networkDescription"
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
