/**
 * Edit a user: name, email, phone and picture, by the user (ProfileButton) or
 * a system administrator (Users page), who can also set the system
 * administrator flag. Without a user it invites a new one (Users page and
 * Members panel): the same fields, a username and the user's first project,
 * with a warning when the user seems to exist already.
 */
import { useEffect, useRef, useState } from "react";
import { ROLES, type InviteResult, type Plan, type PublicUser, type Role } from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { Dialog, ErrorText, Field, useAction } from "./ui";
import { UserAvatar } from "./UserAvatar";
import { findExistingUser } from "./existingUser";
import { pictureFromFile } from "./userPicture";

type Props = { onClose(): void } & (
  | { user: PublicUser; onSaved(saved: PublicUser): void }
  | {
      user: null;
      /** Projects the user may be invited into (the signed-in user administers them). */
      projects: { id: string; name: string }[];
      /** Invite into a project, also as a system administrator (Members panel). */
      projectRequired?: boolean;
      /** What to do instead when the user exists already. */
      existingUserHint: string;
      onInvited(result: InviteResult): void;
    }
);

export function UserDialog(props: Props) {
  const { user, onClose } = props;
  const { user: me, updateUser } = useAuth();
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [picture, setPicture] = useState(user?.picture ?? null);
  const [isSystemAdmin, setIsSystemAdmin] = useState(user?.isSystemAdmin ?? false);
  // Only system administrators may invite a user without a project.
  const projectOptional = !props.user && !props.projectRequired && (me?.isSystemAdmin ?? false);
  const [first, setFirst] = useState<FirstProject>({
    projectId: props.user || projectOptional ? "" : (props.projects[0]?.id ?? ""),
    planId: "",
    role: "EDITOR",
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useAction();

  // Users to compare a new one with. Without them the server still refuses a taken username.
  const inviting = !user;
  const [users, setUsers] = useState<PublicUser[]>([]);
  useEffect(() => {
    if (inviting) void api.users.list().then(setUsers, () => undefined);
  }, [inviting]);
  const existing = inviting ? findExistingUser(users, username, email) : null;

  const valid = user
    ? displayName.trim() !== ""
    : username.trim() !== "" &&
      email.trim() !== "" &&
      existing?.by !== "username" &&
      (projectOptional || first.projectId !== "");

  const save = () => {
    if (!valid || busy) return;
    void run(async () => {
      if (!props.user) {
        props.onInvited(
          await api.users.invite({
            username: username.trim(),
            displayName: displayName.trim() || username.trim(),
            email: email.trim(),
            phone,
            picture,
            isSystemAdmin,
            projectId: first.projectId || null,
            planId: first.planId || null,
            role: first.role,
          }),
        );
        return;
      }
      const { user, onSaved } = props;
      const saved = await api.users.update(user.id, {
        version: user.version,
        displayName: displayName.trim(),
        email,
        phone,
        ...(picture !== (user.picture ?? null) && { picture }),
        ...(me?.isSystemAdmin && { isSystemAdmin }),
      });
      if (saved.id === me?.id) updateUser(saved);
      onSaved(saved);
    });
  };

  return (
    <Dialog
      title={user ? `Edit user ${user.username}` : "New user"}
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" disabled={busy || !valid} onClick={save}>
            {user ? "Save" : existing?.by === "email" ? "Invite anyway" : "Invite"}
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
        {!user && <p className="pp-hint">The user gets an email with a link to set a password.</p>}
        <div className="pp-row pp-picture-row">
          <UserAvatar name={displayName || username} picture={picture} large />
          <input
            ref={fileRef}
            type="file"
            name="editUserPicture"
            aria-label="Profile picture"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // the same file can be chosen again
              if (file) void run(async () => setPicture(await pictureFromFile(file)));
            }}
          />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}>
            {picture ? "Change picture…" : "Add picture…"}
          </button>
          {picture && (
            <button type="button" disabled={busy} onClick={() => setPicture(null)}>
              Remove picture
            </button>
          )}
        </div>
        {!user && (
          <Field label="Username">
            <input
              name="newUserUsername"
              autoComplete="off"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </Field>
        )}
        <Field label="Display name">
          <input
            name="editUserDisplayName"
            placeholder={username}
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
        {user && user.authSource !== "local" && (
          <p className="pp-hint">
            The name and email are updated from{" "}
            {user.authSource === "sso" ? "single sign-on" : "LDAP"} at each sign-in.
          </p>
        )}
        <Field label="Phone number">
          <input
            name="editUserPhone"
            type="tel"
            maxLength={50}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        {!props.user && (
          <FirstProjectFields
            projects={props.projects}
            optional={projectOptional}
            value={first}
            onChange={setFirst}
          />
        )}
        {me?.isSystemAdmin && (
          <label className="pp-check">
            <input
              type="checkbox"
              name="editUserSystemAdmin"
              checked={isSystemAdmin}
              onChange={(e) => setIsSystemAdmin(e.target.checked)}
            />
            System administrator
          </label>
        )}
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      {!props.user && existing && (
        <p className="pp-warning" role="alert">
          {existing.by === "username"
            ? `The username is already taken by ${existing.user.displayName}.`
            : `${existing.user.displayName} (${existing.user.username}) already has this email address.`}{" "}
          {props.existingUserHint}
        </p>
      )}
      <ErrorText error={error} />
    </Dialog>
  );
}

interface FirstProject {
  /** "" = none yet. */
  projectId: string;
  /** "" = all plans. */
  planId: string;
  role: Role;
}

/** The project (or one plan of it) a new user is added to, and the role there. */
function FirstProjectFields({
  projects,
  optional,
  value,
  onChange,
}: {
  projects: { id: string; name: string }[];
  optional: boolean;
  value: FirstProject;
  onChange(value: FirstProject): void;
}) {
  const { projectId } = value;
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => {
    setPlans([]);
    if (!projectId) return;
    let current = true;
    api.plans.list(projectId).then(
      (list) => current && setPlans(list),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [projectId]);

  return (
    <>
      <Field label="First project">
        <select
          name="newUserProjectId"
          value={projectId}
          onChange={(e) => onChange({ ...value, projectId: e.target.value, planId: "" })}
        >
          {optional && <option value="">(no project yet)</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      {projectId && (
        <div className="pp-row">
          <Field label="Plan">
            <select
              name="newUserPlanId"
              value={value.planId}
              onChange={(e) => onChange({ ...value, planId: e.target.value })}
            >
              <option value="">All plans</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Role">
            <select
              name="newUserRole"
              value={value.role}
              onChange={(e) => onChange({ ...value, role: e.target.value as Role })}
            >
              {ROLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </>
  );
}
