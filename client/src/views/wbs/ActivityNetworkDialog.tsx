/**
 * Create an activity network (top bar: Activity networks → + New activity
 * network…), or edit or delete one (Project panel: Edit). Its scope (which
 * WBS's codes it shows) is chosen when it is created.
 */
import { useState } from "react";
import type { ActivityNetwork, WBSProject } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export function ActivityNetworkDialog({
  projectId,
  wbsProjects,
  network = null,
  onClose,
  onChanged,
}: {
  projectId: string;
  wbsProjects: WBSProject[];
  /** The network to edit; null to create a new one. */
  network?: ActivityNetwork | null;
  onClose(): void;
  /** After a create or save (with the network) or a delete (null). */
  onChanged(network: ActivityNetwork | null): void;
}) {
  const [name, setName] = useState(network?.name ?? "");
  const [wbsProjectId, setWbsProjectId] = useState(
    network ? (network.wbsProjectId ?? "") : wbsProjects.length === 1 ? wbsProjects[0]!.id : "",
  );
  const [description, setDescription] = useState(network?.description ?? "");
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "";

  const save = () => {
    if (!valid || busy) return;
    void run(async () => {
      onChanged(
        network
          ? await api.activityNetworks.update(network.id, {
              version: network.version,
              name: name.trim(),
              description,
            })
          : await api.activityNetworks.create(projectId, {
              name: name.trim(),
              description,
              wbsProjectId: wbsProjectId || null,
            }),
      );
    });
  };
  const remove = () => {
    if (!network) return;
    if (
      !window.confirm(
        `Delete the activity network '${network.name}'? Its work packages and dependencies stay in the WBS. This cannot be undone.`,
      )
    )
      return;
    void run(async () => {
      await api.activityNetworks.delete(network.id);
      onChanged(null);
    });
  };

  const scope = wbsProjects.find((w) => w.id === wbsProjectId);
  return (
    <Dialog
      title={network ? "Edit activity network" : "New activity network"}
      onClose={onClose}
      footer={
        <>
          {network && (
            <button type="button" className="pp-danger" onClick={remove} disabled={busy}>
              Delete activity network
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {network ? "Save" : "Create"}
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
        <Field label="Name">
          <input
            name="networkName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Delivery network"
            autoFocus
          />
        </Field>
        {network ? (
          <p className="pp-hint">
            Work packages from:{" "}
            {scope ? `${scope.projectNumber} ${scope.name}` : "all WBS of the project"}
          </p>
        ) : (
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
        )}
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
