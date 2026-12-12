/** Give an existing user a role in the project, or in one plan of it (Members panel: + Member). */
import { useState } from "react";
import {
  ROLES,
  type Plan,
  type PublicUser,
  type Role,
  type RoleAssignment,
} from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export function MemberDialog({
  projectId,
  plans,
  users,
  members,
  onClose,
  onAdded,
}: {
  projectId: string;
  plans: Plan[];
  users: PublicUser[];
  /** The roles given in the project so far. */
  members: RoleAssignment[];
  onClose(): void;
  onAdded(): void;
}) {
  const [userId, setUserId] = useState("");
  const [planId, setPlanId] = useState("");
  const [role, setRole] = useState<Role>("EDITOR");
  const { busy, error, run } = useAction();
  const planName = (id: string | null) =>
    id ? (plans.find((p) => p.id === id)?.name ?? id) : "All plans";
  const current = members.filter((m) => m.userId === userId);
  const duplicate = current.some((m) => m.role === role && (m.planId ?? "") === planId);
  const valid = userId !== "" && !duplicate;

  const add = () => {
    if (!valid || busy) return;
    void run(async () => {
      await api.projects.assignRole(projectId, { userId, planId: planId || null, role });
      onAdded();
    });
  };

  return (
    <Dialog
      title="Add member"
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" disabled={busy || !valid} onClick={add}>
            Add
          </button>
        </>
      }
    >
      <Field label="User">
        <select name="memberUserId" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Choose…</option>
          {[...users]
            .sort((a, b) => a.displayName.localeCompare(b.displayName))
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName} ({u.username})
              </option>
            ))}
        </select>
      </Field>
      <Field label="Plan">
        <select name="memberPlanId" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          <option value="">All plans</option>
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Role">
        <select name="memberRole" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Field>
      {current.length > 0 && (
        <p className={duplicate ? "pp-warning" : "pp-hint"} role="status">
          {duplicate ? "The user already has this role. " : ""}
          Current roles: {current.map((m) => `${m.role} (${planName(m.planId)})`).join(", ")}.
        </p>
      )}
      <ErrorText error={error} />
    </Dialog>
  );
}
