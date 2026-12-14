/**
 * Members panel: who has which role in the project, laid out like the Products
 * panel: a line per member (picture, name, the positions they hold in the
 * project's organizations, email and phone) and under it a line per role
 * (the Roles toggle hides these lines). Filter chips for roles and a text search. Its administrators add existing
 * users (+ Member), invite new ones (+ User) and remove roles.
 */
import { useEffect, useMemo, useState } from "react";
import { type InviteResult, type OrgPosition, ROLES, type Role } from "@planning/shared";
import { api } from "../../api/client";
import { InvitedNotice } from "../../components/PasswordLinkNotice";
import { Badge, Empty, ErrorText, useAction } from "../../components/ui";
import { UserAvatar } from "../../components/UserAvatar";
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
  const { data: positions } = useLive(
    async () => {
      const [list, organizations] = await Promise.all([
        api.organizations.projectPositions(project.id),
        api.organizations.list(project.id),
      ]);
      const names = new Map(organizations.map((o) => [o.id, o.name]));
      return list.map((p) => ({ ...p, organizationName: names.get(p.organizationId) ?? "" }));
    },
    (c) => c.entityType === "orgPosition" || c.entityType === "organization",
    [project.id],
  );
  const [roles, setRoles] = useState<Role[]>([]);
  const [text, setText] = useState("");
  /** Whether the role lines are shown under each member. */
  const [showRoles, setShowRoles] = useState(true);
  const { busy, error, run } = useAction();
  const [dialog, setDialog] = useState<"member" | "user" | null>(null);
  const [invited, setInvited] = useState<InviteResult | null>(null);
  const planName = (id: string | null) =>
    id ? (plans.find((p) => p.id === id)?.name ?? id) : "All plans";

  /** Members in name order, each with their roles (those of the filter) and positions. */
  const grouped = useMemo(() => {
    const byUser = new Map<string, NonNullable<typeof members>>();
    for (const m of members ?? []) byUser.set(m.userId, [...(byUser.get(m.userId) ?? []), m]);
    return [...byUser].map(([userId, assignments]) => {
      const user = users.find((u) => u.id === userId);
      return {
        userId,
        user,
        name: user?.displayName ?? userId,
        assignments,
        held: (positions ?? []).filter((p: OrgPosition) => p.userId === userId),
      };
    });
  }, [members, users, positions]);
  const needle = text.trim().toLowerCase();
  const shown = grouped
    .map((g) => ({
      ...g,
      assignments:
        roles.length === 0 ? g.assignments : g.assignments.filter((m) => roles.includes(m.role)),
    }))
    .filter(
      (g) =>
        g.assignments.length > 0 &&
        (!needle ||
          [
            g.name,
            g.user?.username,
            g.user?.email,
            g.user?.phone,
            ...g.held.map((p) => p.title),
            ...g.assignments.map((m) => planName(m.planId)),
          ].some((t) => t?.toLowerCase().includes(needle))),
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="pp-panel pp-members">
      <div className="pp-toolbar">
        {canEdit && (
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
        )}
        {canEdit && localAccounts && (
          <button
            type="button"
            title="Invite a new user into this project"
            onClick={() => setDialog("user")}
          >
            + User
          </button>
        )}
        <input
          type="search"
          aria-label="Search members"
          name="memberSearch"
          placeholder="Search"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          aria-pressed={showRoles}
          onClick={() => setShowRoles(!showRoles)}
          title={
            showRoles ? "Hide the roles under each member" : "Show the roles under each member"
          }
        >
          Roles
        </button>
      </div>
      <div className="pp-product-filter">
        <fieldset role="group" aria-label="Roles">
          <legend>Roles</legend>
          {ROLES.map((r) => (
            <label key={r} className="pp-chip">
              <input
                type="checkbox"
                name={`memberRole-${r}`}
                checked={roles.includes(r)}
                onChange={(e) =>
                  setRoles(
                    e.target.checked
                      ? ROLES.filter((x) => x === r || roles.includes(x))
                      : roles.filter((x) => x !== r),
                  )
                }
              />
              {r}
            </label>
          ))}
        </fieldset>
      </div>
      <ErrorText error={error} />
      {invited && <InvitedNotice result={invited} />}
      <div className="pp-scroll">
        {members && shown.length === 0 && (
          <Empty>
            {members.length === 0
              ? "The project has no members yet."
              : "No members match the filter."}
          </Empty>
        )}
        {shown.length > 0 && (
          <table className="pp-table pp-member-table" aria-label="Members">
            {shown.map(({ userId, name, user, held, assignments }) => (
              <tbody key={userId} aria-label={name}>
                <tr className="pp-member-row">
                  <th colSpan={3} scope="rowgroup">
                    <span className="pp-row">
                      <UserAvatar name={name} picture={user?.picture} />
                      <span className="pp-member-name">{name}</span>
                      {held.map((p) => (
                        <Badge
                          key={p.id}
                          className="pp-b-position"
                          title={`Position in ${p.organizationName}`}
                        >
                          {p.title}
                        </Badge>
                      ))}
                      {user?.invitationPending && (
                        <Badge className="pp-b-pending" title="Has not set a password yet">
                          Invited
                        </Badge>
                      )}
                    </span>
                    {user && (user.email || user.phone) && (
                      <span className="pp-member-contact">
                        {[user.email, user.phone].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </th>
                </tr>
                {showRoles &&
                  assignments.map((m) => (
                    <tr key={m.id} className="pp-member-role">
                      <td>{m.role}</td>
                      <td>{planName(m.planId)}</td>
                      <td className="pp-member-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="pp-link"
                            aria-label={`Remove ${m.role} of ${name}`}
                            disabled={busy}
                            onClick={() =>
                              run(() => api.projects.removeRole(project.id, m.id)).then(
                                reloadMembers,
                              )
                            }
                          >
                            Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
        )}
      </div>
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
