/**
 * Resources: project members assigned to a task, a work package or a product,
 * each shown with their picture and name. The server checks that new ones are
 * members of the project; one who left the project may stay on the list.
 */
import { useId, useMemo } from "react";
import type { PublicUser } from "@planning/shared";
import { api } from "../api/client";
import { useLive, useProject } from "../workspace/ProjectContext";
import { UserAvatar } from "./UserAvatar";

/** The users with a role in a project (any plan), by name; kept live. */
export function useProjectMembers(projectId: string): PublicUser[] {
  const { users } = useProject();
  const { data } = useLive(
    () => api.projects.members(projectId),
    (c) => c.entityType === "roleAssignment" && c.projectId === projectId,
    [projectId],
  );
  return useMemo(() => {
    const ids = new Set((data ?? []).map((a) => a.userId));
    return users
      .filter((u) => ids.has(u.id))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [data, users]);
}

export function ResourcesField({
  projectId,
  value,
  onChange,
  disabled = false,
  label = "Resources",
}: {
  projectId: string;
  value: string[];
  onChange(ids: string[]): void;
  disabled?: boolean;
  label?: string;
}) {
  const { users } = useProject();
  const members = useProjectMembers(projectId);
  const id = useId();
  const memberIds = new Set(members.map((m) => m.id));
  const available = members.filter((m) => !value.includes(m.id));
  return (
    <div className="pp-resources" role="group" aria-labelledby={`${id}-label`}>
      <span id={`${id}-label`} className="pp-resources-label">
        {label}
      </span>
      {value.length === 0 && <span className="pp-hint">None</span>}
      <ul className="pp-resource-list">
        {value.map((userId) => {
          const user = users.find((u) => u.id === userId);
          const name = user?.displayName ?? "Unknown user";
          return (
            <li key={userId} className="pp-resource">
              <UserAvatar name={name} picture={user?.picture} />
              <span>{name}</span>
              {!memberIds.has(userId) && members.length > 0 && (
                <span className="pp-hint" title="No longer has a role in this project">
                  (not a member)
                </span>
              )}
              {!disabled && (
                <button
                  type="button"
                  className="pp-resource-remove"
                  aria-label={`Remove ${name}`}
                  title={`Remove ${name}`}
                  onClick={() => onChange(value.filter((v) => v !== userId))}
                >
                  ×
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!disabled && (
        <select
          name="addResource"
          aria-label={`Add a resource (${label})`}
          value=""
          disabled={available.length === 0}
          onChange={(e) => {
            if (e.target.value) onChange([...value, e.target.value]);
          }}
        >
          <option value="">
            {available.length === 0 ? "No more project members" : "+ Add a project member…"}
          </option>
          {available.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
