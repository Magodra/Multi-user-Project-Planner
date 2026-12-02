/**
 * Set-password links: the token is "<userId>.<secret>". Only a SHA-256 hash of
 * the secret is stored on the user (`passwordSetup`), so a leaked data
 * directory or database does not reveal usable links.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { PasswordSetup } from "@planning/shared";

const hash = (secret: string): string => createHash("sha256").update(secret).digest("hex");

export function newPasswordLink(
  userId: string,
  hours: number,
  now = Date.now(),
): { token: string; setup: PasswordSetup } {
  const secret = randomBytes(32).toString("base64url");
  return {
    token: `${userId}.${secret}`,
    setup: {
      tokenHash: hash(secret),
      expiresAt: new Date(now + hours * 3_600_000).toISOString(),
    },
  };
}

/** The user id a token claims to belong to (not yet verified). */
export function tokenUserId(token: string): string | null {
  const dot = token.indexOf(".");
  return dot > 0 ? token.slice(0, dot) : null;
}

export function verifyPasswordLink(
  token: string,
  setup: PasswordSetup | null | undefined,
  now = Date.now(),
): boolean {
  if (!setup || Date.parse(setup.expiresAt) < now) return false;
  const secret = token.slice(token.indexOf(".") + 1);
  const actual = Buffer.from(hash(secret), "hex");
  const expected = Buffer.from(setup.tokenHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** The client's set-password page for a token; `appUrl` is where the client is served. */
export function passwordLinkUrl(appUrl: string, token: string): string {
  return `${appUrl}#/set-password?token=${encodeURIComponent(token)}`;
}
