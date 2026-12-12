/** What became of a set-password link: shown after inviting a user or sending a new link. */
import { useState } from "react";
import type { InviteResult, PasswordLinkResult } from "@planning/shared";

/** After inviting a user. */
export function InvitedNotice({ result }: { result: InviteResult }) {
  return (
    <>
      <p className="pp-notice" role="status">
        <b>{result.user.displayName}</b> was added.
      </p>
      <PasswordLinkNotice key={result.user.id} email={result.user.email} result={result} />
    </>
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
  // For a user who has a password, the link is not shown here (it could take over the account).
  if (!result.setupUrl)
    return (
      <p className="pp-hint pp-notice" role="status">
        The link was not emailed ({result.mailError}). The email to {email}, with the link, was
        written to the server log.
      </p>
    );
  return (
    <div className="pp-notice" role="status">
      <p className="pp-hint">
        The link could not be emailed ({result.mailError}). Send it to the user yourself; it can be
        used once:
      </p>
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
    </div>
  );
}
