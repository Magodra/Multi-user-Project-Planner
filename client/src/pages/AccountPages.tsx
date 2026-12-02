/** Pages for people who are not signed in: create an account, set a password from an emailed link. */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { AuthInfo } from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { ErrorText, Field, useAction } from "../components/ui";
import { configError } from "../config";

/** Self-registration (local mode with `auth.local.allowSignUp`). */
export function SignUpPage() {
  const [info, setInfo] = useState<AuthInfo | null>(null);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    if (configError) return setError(configError);
    api.auth
      .info()
      .then(setInfo, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [setError]);

  const submit = () =>
    run(async () => {
      await api.auth.signUp({ username, displayName: displayName || username, email });
      setSentTo(email);
    });

  return (
    <main className="pp-center">
      <form
        className="pp-login"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h1>Create an account</h1>
        {sentTo ? (
          <p>
            We have sent an email to <b>{sentTo}</b> with a link to set your password. An
            administrator will then add you to projects.
          </p>
        ) : info && !info.signUpAllowed ? (
          <p className="pp-hint">
            Accounts are created by an administrator here. Ask one to invite you.
          </p>
        ) : (
          <>
            <Field label="Username">
              <input
                name="username"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
              />
            </Field>
            <Field label="Display name">
              <input
                name="displayName"
                autoComplete="name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={username}
              />
            </Field>
            <Field label="Email">
              <input
                name="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <button type="submit" className="pp-primary" disabled={busy || !info}>
              Create account
            </button>
          </>
        )}
        <ErrorText error={error} />
        <p className="pp-hint">
          <Link to="/">Back to sign in</Link>
        </p>
      </form>
    </main>
  );
}

/** Opened from an emailed link (`#/set-password?token=…`): choose a password and sign in. */
export function SetPasswordPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const { busy, error, setError, run } = useAction();

  useEffect(() => {
    if (configError) setError(configError);
    else if (!token) setError("The link is incomplete. Open it again from the email.");
  }, [token, setError]);

  const submit = () =>
    run(async () => {
      if (password !== repeat) throw new Error("The passwords are not the same");
      const result = await api.auth.setPassword(token, password);
      // Leave the token out of the browser history.
      navigate("/", { replace: true });
      signIn(result);
    });

  return (
    <main className="pp-center">
      <form
        className="pp-login"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <h1>Set your password</h1>
        <Field label="New password">
          <input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoFocus
          />
        </Field>
        <Field label="Repeat password">
          <input
            name="repeatPassword"
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            required
          />
        </Field>
        <button type="submit" className="pp-primary" disabled={busy || !token}>
          Set password and sign in
        </button>
        <ErrorText error={error} />
        <p className="pp-hint">
          <Link to="/">Back to sign in</Link>
        </p>
      </form>
    </main>
  );
}
