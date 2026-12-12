/** Does a user to be invited already exist? Usernames are unique; emails should be. */
import type { PublicUser } from "@planning/shared";

export interface ExistingUser {
  user: PublicUser;
  /** The username is refused by the server; the same email is only suspicious. */
  by: "username" | "email";
}

export function findExistingUser(
  users: PublicUser[],
  username: string,
  email: string,
): ExistingUser | null {
  const same = (a: string, b: string) =>
    b.trim() !== "" && a.trim().toLowerCase() === b.trim().toLowerCase();
  const byName = users.find((u) => same(u.username, username));
  if (byName) return { user: byName, by: "username" };
  const byEmail = users.find((u) => same(u.email, email));
  return byEmail ? { user: byEmail, by: "email" } : null;
}
