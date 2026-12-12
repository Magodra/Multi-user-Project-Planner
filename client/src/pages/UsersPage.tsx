/**
 * User administration: invite users (local mode), connect users to projects
 * and remove them again. System administrators also edit users and send new
 * set-password links. Project administrators work in the projects they
 * administer; the server enforces all of it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ROLES,
  type AuthInfo,
  type InviteResult,
  type PasswordLinkResult,
  type Plan,
  type ProjectSummary,
  type PublicUser,
  type Role,
  type UserMembership,
} from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { InvitedNotice, PasswordLinkNotice } from "../components/PasswordLinkNotice";
import { Page } from "../components/PageHeader";
import { Badge, Empty, ErrorText, Field, useAction } from "../components/ui";
import { UserAvatar } from "../components/UserAvatar";
import { UserDialog } from "../components/UserDialog";

interface Data {
  info: AuthInfo;
  users: PublicUser[];
  memberships: UserMembership[];
  projects: ProjectSummary[];
}

export function UsersPage() {
  const { user: me } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [search, setSearch] = useState("");
  const [withoutProjects, setWithoutProjects] = useState(false);
  const [editing, setEditing] = useState<PublicUser | null>(null);
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState<InviteResult | null>(null);
  /** The user last sent a password link, and how it went (shown on the user's card). */
  const [linkSent, setLinkSent] = useState<{
    userId: string;
    result: PasswordLinkResult | null;
  } | null>(null);
  const link = useAction();
  const { busy, error, run } = useAction();

  const reload = useCallback(
    () =>
      run(async () => {
        const [info, users, memberships, projects] = await Promise.all([
          api.auth.info(),
          api.users.list(),
          api.users.memberships(),
          api.projects.list(),
        ]);
        setData({ info, users, memberships, projects });
      }),
    [run],
  );
  useEffect(() => void reload(), [reload]);

  const sysAdmin = me?.isSystemAdmin ?? false;
  const adminProjects = useMemo(
    () => (data?.projects ?? []).filter((p) => p.canEdit),
    [data?.projects],
  );
  const adminIds = useMemo(() => new Set(adminProjects.map((p) => p.id)), [adminProjects]);
  const byUser = useMemo(() => {
    const map = new Map<string, UserMembership[]>();
    for (const m of data?.memberships ?? [])
      map.set(m.assignment.userId, [...(map.get(m.assignment.userId) ?? []), m]);
    return map;
  }, [data?.memberships]);

  const page = {
    current: "users" as const,
    showUsers: true,
    onProfileSaved: () => void reload(),
    className: "pp-users-page",
  };

  if (!data) return <Page {...page}>{error ? <ErrorText error={error} /> : <p>Loading…</p>}</Page>;
  if (!sysAdmin && adminProjects.length === 0)
    return (
      <Page {...page}>
        <Empty>Only system administrators and project administrators can manage users.</Empty>
      </Page>
    );

  const needle = search.trim().toLowerCase();
  const shown = data.users
    .filter(
      (u) =>
        !needle ||
        [u.displayName, u.username, u.email, u.phone ?? ""].some((v) =>
          v.toLowerCase().includes(needle),
        ),
    )
    .filter((u) => !withoutProjects || !byUser.has(u.id))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const local = data.info.mode === "local";

  return (
    <Page {...page}>
      <ErrorText error={error} />
      {local ? (
        <div className="pp-toolbar">
          <button type="button" className="pp-primary" onClick={() => setInviting(true)}>
            + User
          </button>
        </div>
      ) : (
        <p className="pp-hint">
          Users are created when they first sign in through{" "}
          {data.info.mode === "sso" ? "single sign-on" : "LDAP"}. Connect them to projects here.
        </p>
      )}
      {invited && <InvitedNotice result={invited} />}

      <section>
        <div className="pp-row">
          <Field label="Search">
            <input
              name="userSearch"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, username, email or phone"
            />
          </Field>
          <label className="pp-check">
            <input
              type="checkbox"
              name="usersWithoutProjects"
              checked={withoutProjects}
              onChange={(e) => setWithoutProjects(e.target.checked)}
            />
            Only users without projects
          </label>
        </div>
        {shown.length === 0 && <Empty>No users match.</Empty>}
        <ul className="pp-cards pp-user-list">
          {shown.map((u) => (
            <li key={u.id} className="pp-card pp-user" data-username={u.username}>
              <header className="pp-row">
                <UserAvatar name={u.displayName} picture={u.picture} />
                <span>
                  <b>{u.displayName}</b> <span className="pp-hint">{u.username}</span>
                  {u.email && <span className="pp-hint"> · {u.email}</span>}
                  {u.phone && <span className="pp-hint"> · {u.phone}</span>}
                </span>
                {u.isSystemAdmin && (
                  <Badge className="pp-b-admin" title="System administrator: all rights everywhere">
                    SYSTEM ADMIN
                  </Badge>
                )}
                {u.invitationPending && (
                  <Badge className="pp-b-pending" title="The user has not set a password yet">
                    INVITED
                  </Badge>
                )}
                {u.authSource !== "local" && (
                  <Badge className="pp-b-type" title="Signs in through">
                    {u.authSource.toUpperCase()}
                  </Badge>
                )}
                <span className="pp-spacer" />
                {sysAdmin && local && u.authSource === "local" && (
                  <button
                    type="button"
                    disabled={busy || link.busy}
                    onClick={() => {
                      setLinkSent({ userId: u.id, result: null });
                      void link.run(async () => {
                        const result = await api.users.sendPasswordLink(u.id);
                        setLinkSent({ userId: u.id, result });
                      });
                    }}
                    title={
                      u.invitationPending
                        ? "Email a new link to set a password; older links stop working"
                        : "Email the user a link to reset the password; older links stop working"
                    }
                  >
                    {u.invitationPending ? "Send invitation again" : "Send password link"}
                  </button>
                )}
                {sysAdmin && (
                  <button type="button" onClick={() => setEditing(u)}>
                    Edit
                  </button>
                )}
              </header>
              {linkSent?.userId === u.id && (
                <>
                  <ErrorText error={link.error} />
                  {linkSent.result && (
                    <PasswordLinkNotice email={u.email} result={linkSent.result} />
                  )}
                </>
              )}
              <Memberships
                memberships={byUser.get(u.id) ?? []}
                canRemove={(projectId) => adminIds.has(projectId)}
                busy={busy}
                onRemove={(m) =>
                  void run(() =>
                    api.projects.removeRole(m.assignment.projectId, m.assignment.id),
                  ).then(() => reload())
                }
              />
              {adminProjects.length > 0 && (
                <AddToProject
                  projects={adminProjects}
                  busy={busy}
                  onAdd={(projectId, planId, role) =>
                    void run(() =>
                      api.projects.assignRole(projectId, { userId: u.id, planId, role }),
                    ).then(() => reload())
                  }
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      {inviting && (
        <UserDialog
          user={null}
          projects={adminProjects}
          existingUserHint="To add an existing user to a project, use Add to project in the list."
          onClose={() => setInviting(false)}
          onInvited={(result) => {
            setInviting(false);
            setInvited(result);
            void reload();
          }}
        />
      )}
      {editing && (
        <UserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
    </Page>
  );
}

function Memberships({
  memberships,
  canRemove,
  busy,
  onRemove,
}: {
  memberships: UserMembership[];
  canRemove(projectId: string): boolean;
  busy: boolean;
  onRemove(m: UserMembership): void;
}) {
  if (memberships.length === 0) return <p className="pp-hint">Not in any project.</p>;
  const removable = memberships.some((m) => canRemove(m.assignment.projectId));
  return (
    <table className="pp-table pp-memberships">
      <thead>
        <tr>
          <th>Project</th>
          <th>Plan</th>
          <th>Role</th>
          {removable && <th aria-label="Actions" />}
        </tr>
      </thead>
      <tbody>
        {memberships.map((m) => (
          <tr key={m.assignment.id}>
            <td>{m.projectName}</td>
            <td>{m.planName ?? <span className="pp-hint">All plans</span>}</td>
            <td>
              <Badge className="pp-b-type" title="Role">
                {m.assignment.role}
              </Badge>
            </td>
            {removable && (
              <td>
                {canRemove(m.assignment.projectId) && (
                  <button
                    type="button"
                    className="pp-link"
                    disabled={busy}
                    onClick={() => onRemove(m)}
                    aria-label={`Remove from ${m.projectName}${m.planName ? ` / ${m.planName}` : ""} (${m.assignment.role})`}
                  >
                    Remove
                  </button>
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Connect a user to a project (or one plan of it) with a role. */
function AddToProject({
  projects,
  busy,
  onAdd,
}: {
  projects: ProjectSummary[];
  busy: boolean;
  onAdd(projectId: string, planId: string | null, role: Role): void;
}) {
  const [projectId, setProjectId] = useState("");
  const [planId, setPlanId] = useState("");
  const [role, setRole] = useState<Role>("EDITOR");
  const [plans, setPlans] = useState<Plan[]>([]);

  useEffect(() => {
    setPlanId("");
    if (!projectId) return setPlans([]);
    let current = true;
    api.plans.list(projectId).then(
      (list) => current && setPlans(list),
      () => current && setPlans([]),
    );
    return () => {
      current = false;
    };
  }, [projectId]);

  return (
    <div className="pp-row pp-add-to-project">
      <select
        name="addProjectId"
        value={projectId}
        onChange={(e) => setProjectId(e.target.value)}
        aria-label="Project to add the user to"
      >
        <option value="">Add to project…</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      {projectId && (
        <>
          <select
            name="addPlanId"
            value={planId}
            onChange={(e) => setPlanId(e.target.value)}
            aria-label="Plan"
          >
            <option value="">All plans</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            name="addRole"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            aria-label="Role"
          >
            {ROLES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onAdd(projectId, planId || null, role);
              setProjectId("");
            }}
          >
            Add
          </button>
        </>
      )}
    </div>
  );
}
