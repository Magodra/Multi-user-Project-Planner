/**
 * Invite a new local user: the server creates the account (optionally with a
 * role in a project) and emails a set-password link. Used on the Users page
 * and in a project's Members section. Field names, not ids: the form can be
 * shown more than once (e.g. two Project panels).
 */
import { useEffect, useState } from "react";
import { ROLES, type PasswordLinkResult, type Plan, type Role } from "@planning/shared";
import { api } from "../api/client";
import { ErrorText, Field, useAction } from "./ui";

export function InviteUserForm({
  projects,
  fixedProjectId,
  allowNoProject,
  canMakeSystemAdmin,
  onInvited,
}: {
  /** Projects the user may be invited into (the signed-in user administers them). */
  projects: { id: string; name: string }[];
  /** Invite into this project only (the project's Members section). */
  fixedProjectId?: string;
  /** System administrators may create users without a project. */
  allowNoProject: boolean;
  canMakeSystemAdmin: boolean;
  onInvited(): void;
}) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [projectId, setProjectId] = useState(
    fixedProjectId ?? (allowNoProject ? "" : (projects[0]?.id ?? "")),
  );
  const [planId, setPlanId] = useState("");
  const [role, setRole] = useState<Role>("VIEWER");
  const [isSystemAdmin, setIsSystemAdmin] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [result, setResult] = useState<{ email: string; link: PasswordLinkResult } | null>(null);
  const { busy, error, run } = useAction();

  // The projects may arrive after the first render.
  const firstProjectId = projects[0]?.id ?? "";
  useEffect(() => {
    if (!projectId && !allowNoProject && firstProjectId) setProjectId(firstProjectId);
  }, [projectId, allowNoProject, firstProjectId]);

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

  const submit = () =>
    run(async () => {
      const invited = await api.users.invite({
        username,
        displayName: displayName || username,
        email,
        isSystemAdmin,
        projectId: projectId || null,
        planId: projectId && planId ? planId : null,
        role,
      });
      setResult({ email, link: invited });
      setUsername("");
      setDisplayName("");
      setEmail("");
      setIsSystemAdmin(false);
      onInvited();
    });

  return (
    <form
      className="pp-invite"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="pp-row">
        <Field label="Username">
          <input
            name="inviteUsername"
            autoComplete="off"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </Field>
        <Field label="Display name">
          <input
            name="inviteDisplayName"
            autoComplete="off"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={username}
          />
        </Field>
        <Field label="Email">
          <input
            name="inviteEmail"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
      </div>
      <div className="pp-row">
        {!fixedProjectId && (
          <Field label="Project">
            <select
              name="inviteProjectId"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              {allowNoProject && <option value="">(no project yet)</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        {projectId && (
          <>
            <Field label="Plan">
              <select
                name="invitePlanId"
                value={planId}
                onChange={(e) => setPlanId(e.target.value)}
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
                name="inviteRole"
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
              >
                {ROLES.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
          </>
        )}
        {canMakeSystemAdmin && (
          <label className="pp-check">
            <input
              type="checkbox"
              name="inviteSystemAdmin"
              checked={isSystemAdmin}
              onChange={(e) => setIsSystemAdmin(e.target.checked)}
            />
            System administrator
          </label>
        )}
        <button
          type="submit"
          className="pp-primary"
          disabled={busy || !username || !email || (!projectId && !allowNoProject)}
        >
          Invite
        </button>
      </div>
      <ErrorText error={error} />
      {result && <PasswordLinkNotice email={result.email} result={result.link} />}
    </form>
  );
}

/** Outcome of sending a set-password link: sent, or the link to pass on. */
export function PasswordLinkNotice({
  email,
  result,
}: {
  email: string;
  result: PasswordLinkResult;
}) {
  const [copied, setCopied] = useState(false);
  if (result.mailSent)
    return (
      <p className="pp-hint pp-notice">An email with a set-password link was sent to {email}.</p>
    );
  return (
    <div className="pp-notice" role="status">
      <p className="pp-hint">
        The link could not be emailed ({result.mailError}). Send it to the user yourself; it can be
        used once:
      </p>
      {result.setupUrl && (
        <div className="pp-row">
          <input
            name="setupUrl"
            readOnly
            value={result.setupUrl}
            aria-label="Set-password link"
            onFocus={(e) => e.target.select()}
          />
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard.writeText(result.setupUrl!).then(() => setCopied(true))
            }
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </div>
  );
}
