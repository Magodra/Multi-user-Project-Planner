/**
 * Create an organization (top bar: Organizations → + New organization…), or
 * rename, describe or delete one (Project panel: Edit; Organization panel:
 * Organization…), and choose how its 2nd and 3rd reporting lines are drawn.
 */
import { useState } from "react";
import {
  ORG_CONNECTORS,
  ORG_CONNECTOR_LABELS,
  type OrgConnector,
  type Organization,
  REPORTING_LEVELS,
  connectorOf,
  reportingLevelText,
  MAX_LINE_LABEL,
} from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export function OrganizationDialog({
  projectId,
  organization = null,
  onClose,
  onChanged,
}: {
  projectId: string;
  /** The organization to edit; null to create a new one. */
  organization?: Organization | null;
  onClose(): void;
  /** After a create or save (with the organization) or a delete (null). */
  onChanged(organization: Organization | null): void;
}) {
  const [name, setName] = useState(organization?.name ?? "");
  const [description, setDescription] = useState(organization?.description ?? "");
  const [connectors, setConnectors] = useState<Record<"2" | "3", OrgConnector>>({
    "2": connectorOf(organization, 2),
    "3": connectorOf(organization, 3),
  });
  const [lineLabels, setLineLabels] = useState<Record<"2" | "3", string>>({
    "2": organization?.lineLabels?.["2"] ?? "",
    "3": organization?.lineLabels?.["3"] ?? "",
  });
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "";

  const save = () => {
    if (!valid || busy) return;
    void run(async () => {
      onChanged(
        organization
          ? await api.organizations.update(organization.id, {
              version: organization.version,
              name: name.trim(),
              description,
              connectors,
              lineLabels,
            })
          : await api.organizations.create(projectId, {
              name: name.trim(),
              description,
              connectors,
              lineLabels,
            }),
      );
    });
  };
  const remove = () => {
    if (!organization) return;
    if (
      !window.confirm(
        `Delete the organization '${organization.name}' with all its positions? Its elements are removed from the project's reports. This cannot be undone.`,
      )
    )
      return;
    void run(async () => {
      await api.organizations.delete(organization.id);
      onChanged(null);
    });
  };

  return (
    <Dialog
      title={organization ? "Edit organization" : "New organization"}
      onClose={onClose}
      footer={
        <>
          {organization && (
            <button type="button" className="pp-danger" onClick={remove} disabled={busy}>
              Delete organization
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {organization ? "Save" : "Create"}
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
            name="organizationName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Project team"
            autoFocus
          />
        </Field>
        <Field label="Description">
          <textarea
            name="organizationDescription"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        {REPORTING_LEVELS.map((level) => (
          <div key={level} className="pp-row">
            <Field label={`${reportingLevelText(level)} name`}>
              <input
                name={`organizationLineLabel${level}`}
                value={lineLabels[`${level}`]}
                maxLength={MAX_LINE_LABEL}
                placeholder={reportingLevelText(level)}
                title="Shown in the legends of the chart and of reports; empty = the default name"
                onChange={(e) => setLineLabels({ ...lineLabels, [`${level}`]: e.target.value })}
              />
            </Field>
            <Field label={`${reportingLevelText(level)} lines`}>
              <select
                name={`organizationConnector${level}`}
                value={connectors[`${level}`]}
                onChange={(e) =>
                  setConnectors({ ...connectors, [`${level}`]: e.target.value as OrgConnector })
                }
              >
                {ORG_CONNECTORS.map((c) => (
                  <option key={c} value={c}>
                    {ORG_CONNECTOR_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        ))}
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
