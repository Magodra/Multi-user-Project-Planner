/** Texts of the emails the server sends. Names are user input: HTML is escaped. */
import type { MailMessage } from "./Mailer.js";

const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

interface LinkMail {
  to: string;
  displayName: string;
  username: string;
  url: string;
  hours: number;
}

function linkMessage(
  mail: LinkMail,
  subject: string,
  intro: string,
  action: string,
  note = "",
): MailMessage {
  const validity = `The link can be used once and is valid for ${mail.hours} hours.${note && ` ${note}`}`;
  return {
    to: mail.to,
    subject,
    text: [
      `Hello ${mail.displayName},`,
      "",
      intro,
      `Your username is: ${mail.username}`,
      "",
      `${action}:`,
      mail.url,
      "",
      validity,
    ].join("\n"),
    html: [
      `<p>Hello ${escapeHtml(mail.displayName)},</p>`,
      `<p>${escapeHtml(intro)}<br>Your username is: <b>${escapeHtml(mail.username)}</b></p>`,
      `<p><a href="${escapeHtml(mail.url)}">${escapeHtml(action)}</a></p>`,
      `<p>${escapeHtml(validity)}</p>`,
    ].join("\n"),
  };
}

export function invitationMail(
  mail: LinkMail & { invitedBy: string; projectName: string | null },
): MailMessage {
  const where = mail.projectName ? ` to the project "${mail.projectName}"` : "";
  return linkMessage(
    mail,
    "You are invited to Project Planner",
    `${mail.invitedBy} has invited you${where} in Project Planner.`,
    "Set your password",
  );
}

export function signUpMail(mail: LinkMail): MailMessage {
  return linkMessage(
    mail,
    "Your Project Planner account",
    "An account has been created for you in Project Planner.",
    "Set your password",
  );
}

/** To a user who has a password: reset it. */
export function passwordLinkMail(mail: LinkMail): MailMessage {
  return linkMessage(
    mail,
    "Reset your Project Planner password",
    "An administrator has sent you a link to reset your password.",
    "Choose a new password",
    "Your current password works until you have chosen a new one.",
  );
}

/** To system administrators: someone created an account and has no projects yet. */
export function newUserNoticeMail(
  to: string,
  user: { displayName: string; username: string; email: string },
  appUrl: string,
): MailMessage {
  const line = `${user.displayName} (${user.username}, ${user.email}) has created an account in Project Planner. Add the user to projects on the Users page.`;
  const url = `${appUrl}#/users`;
  return {
    to,
    subject: `New Project Planner user: ${user.displayName}`,
    text: `${line}\n\n${url}\n`,
    html: `<p>${escapeHtml(line)}</p>\n<p><a href="${escapeHtml(url)}">Users page</a></p>`,
  };
}
