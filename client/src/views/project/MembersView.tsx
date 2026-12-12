/**
 * Members panel: who has which role in the project. Its administrators add
 * existing users (+ Member), invite new ones (+ User) and remove roles.
 */
import { useEffect, useState } from "react";
import type { InviteResult } from "@planning/shared";
import { api } from "../../api/client";
import { InvitedNotice } from "../../components/PasswordLinkNotice";
import { ErrorText, useAction } from "../../components/ui";
import { UserDialog } from "../../components/UserDialog";
import { useLive, useProject } from "../../workspace/ProjectContext";
import { MemberDialog } from "./MemberDialog";

export function MembersView() {
  const { project, plans, users, reloadUsers } = useProject();
  // Only the project's administrators change members; inviting needs local accounts.
  const [canEdit, setCanEdit] = useState(false);
  const [localAccounts, setLocalAccounts] = useState(false);
  useEffect(() => {
    let current = true;
    void Promise.all([api.auth.info(), api.projects.list()]).then(
      ([info, projects]) => {
        if (!current) return;
        setCanEdit(!!projects.find((p) => p.id === project.id)?.canEdit);
        setLocalAccounts(info.mode === "local");
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [project.id]);
  const { data: members, reload: reloadMembers } = useLive(
    () => api.projects.members(project.id),
    (c) => c.entityType === "roleAssignment",
    [project.id],
  );
  const { busy, error, run } = useAction();
  const [dialog, setDialog] = useState<"member" | "user" | null>(null);
  const [invited, setInvited] = useState<InviteResult | null>(null);
  const planName = (id: string | null) =>
    id ? (plans.find((p) => p.id === id)?.name ?? id) : "All plans";

  return (
    <div className="pp-panel pp-scroll">
      {canEdit && (
        <div className="pp-toolbar">
          <button
            type="button"
            className="pp-primary"
            title="Give an existing user a role in this project"
            onClick={() => {
              void reloadUsers();
              setDialog("member");
            }}
          >
            + Member
          </button>
          {localAccounts && (
            <button
              type="button"
              title="Invite a new user into this project"
              onClick={() => setDialog("user")}
            >
              + User
            </button>
          )}
        </div>
      )}
      <ErrorText error={error} />
      {invited && <InvitedNotice result={invited} />}
      <section>
        <h3>Members</h3>
        <table className="pp-table">
          <tbody>
            {members?.map((m) => (
              <tr key={m.id}>
                <td>{users.find((u) => u.id === m.userId)?.displayName ?? m.userId}</td>
                <td>{m.role}</td>
                <td>{planName(m.planId)}</td>
                <td>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        run(() => api.projects.removeRole(project.id, m.id)).then(reloadMembers)
                      }
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {dialog === "member" && (
        <MemberDialog
          projectId={project.id}
          plans={plans}
          users={users}
          members={members ?? []}
          onClose={() => setDialog(null)}
          onAdded={() => {
            setDialog(null);
            void reloadMembers();
          }}
        />
      )}
      {dialog === "user" && (
        <UserDialog
          user={null}
          projects={[project]}
          projectRequired
          existingUserHint="To add an existing user to this project, use + Member."
          onClose={() => setDialog(null)}
          onInvited={(result) => {
            setDialog(null);
            setInvited(result);
            void reloadUsers();
            void reloadMembers();
          }}
        />
      )}
    </div>
  );
}
