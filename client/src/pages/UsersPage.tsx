/**
 * User administration: invite users (local mode), connect users to projects
 * and remove them again. System administrators also edit users and send new
 * set-password links. Project administrators work in the projects they
 * administer; the server enforces all of it.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ROLES,
  type AuthInfo,
  type PasswordLinkResult,
  type Plan,
  type ProjectSummary,
  type PublicUser,
  type Role,
  type UserMembership,
} from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { InviteUserForm, PasswordLinkNotice } from "../components/InviteUserForm";
import { Badge, Dialog, Empty, ErrorText, Field, useAction } from "../components/ui";

interface Data {
  info: AuthInfo;
  users: PublicUser[];
  memberships: UserMembership[];
  projects: ProjectSummary[];
}

export function UsersPage() {
  const { user: me, signOut } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [search, setSearch] = useState("");
  const [withoutProjects, setWithoutProjects] = useState(false);
  const [editing, setEditing] = useState<PublicUser | null>(null);
  const [linkResult, setLinkResult] = useState<{
    email: string;
    result: PasswordLinkResult;
  } | null>(null);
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

  const header = (
    <header className="pp-page-header">
      <Link to="/">← Projects</Link>
      <h1>Users</h1>
      <span className="pp-spacer" />
      <span>{me?.displayName}</span>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </header>
  );

  if (!data)
    return (
      <main className="pp-page">
        {header}
        {error ? <ErrorText error={error} /> : <p>Loading…</p>}
      </main>
    );
  if (!sysAdmin && adminProjects.length === 0)
    return (
      <main className="pp-page">
        {header}
        <Empty>Only system administrators and project administrators can manage users.</Empty>
      </main>
    );

  const needle = search.trim().toLowerCase();
  const shown = data.users
    .filter(
      (u) =>
        !needle ||
        [u.displayName, u.username, u.email].some((v) => v.toLowerCase().includes(needle)),
    )
    .filter((u) => !withoutProjects || !byUser.has(u.id))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
  const local = data.info.mode === "local";

  return (
    <main className="pp-page pp-users-page">
      {header}
      <ErrorText error={error} />
      {local ? (
        <section>
          <h2>Invite a user</h2>
          <p className="pp-hint">
            The user gets an email with a link to set a password.
            {!sysAdmin && " You can invite users into the projects you administer."}
          </p>
          <InviteUserForm
            projects={adminProjects}
            allowNoProject={sysAdmin}
            canMakeSystemAdmin={sysAdmin}
            onInvited={() => void reload()}
          />
        </section>
      ) : (
        <p className="pp-hint">
          Users are created when they first sign in through{" "}
          {data.info.mode === "sso" ? "single sign-on" : "LDAP"}. Connect them to projects here.
        </p>
      )}

      <section>
        <h2>All users</h2>
        <div className="pp-row">
          <Field label="Search">
            <input
              name="userSearch"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, username or email"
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
        {linkResult && <PasswordLinkNotice email={linkResult.email} result={linkResult.result} />}
        {shown.length === 0 && <Empty>No users match.</Empty>}
        <ul className="pp-cards pp-user-list">
          {shown.map((u) => (
            <li key={u.id} className="pp-card pp-user" data-username={u.username}>
              <header className="pp-row">
                <span>
                  <b>{u.displayName}</b> <span className="pp-hint">{u.username}</span>
                  {u.email && <span className="pp-hint"> · {u.email}</span>}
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
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        setLinkResult(null);
                        const result = await api.users.sendPasswordLink(u.id);
                        setLinkResult({ email: u.email, result });
                      })
                    }
                    title="Email a new link to set a password; older links stop working"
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
    </main>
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
  const [role, setRole] = useState<Role>("VIEWER");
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

/** Name, email and the system administrator flag (system administrators). */
function UserDialog({
  user,
  onClose,
  onSaved,
}: {
  user: PublicUser;
  onClose(): void;
  onSaved(): void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email);
  const [isSystemAdmin, setIsSystemAdmin] = useState(user.isSystemAdmin);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      await api.users.update(user.id, {
        version: user.version,
        displayName,
        email,
        isSystemAdmin,
      });
      onSaved();
    });
  return (
    <Dialog
      title={`Edit user ${user.username}`}
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="pp-primary"
            disabled={busy || !displayName}
            onClick={() => void save()}
          >
            Save
          </button>
        </>
      }
    >
      <Field label="Display name">
        <input
          name="editUserDisplayName"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </Field>
      <Field label="Email">
        <input
          name="editUserEmail"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <label className="pp-check">
        <input
          type="checkbox"
          name="editUserSystemAdmin"
          checked={isSystemAdmin}
          onChange={(e) => setIsSystemAdmin(e.target.checked)}
        />
        System administrator
      </label>
      <ErrorText error={error} />
    </Dialog>
  );
}
