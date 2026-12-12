import { describe, expect, it } from "vitest";
import type { PublicUser } from "@planning/shared";
import { findExistingUser } from "./existingUser";

const user = (username: string, email: string) => ({ username, email }) as PublicUser;
const dana = user("dana", "Dana@example.com");
const users = [user("admin", ""), dana, user("eve", "eve@example.com")];

describe("findExistingUser", () => {
  it("finds the same username or email, ignoring case and spaces", () => {
    expect(findExistingUser(users, " DANA ", "new@example.com")).toEqual({
      user: dana,
      by: "username",
    });
    expect(findExistingUser(users, "new", "dana@EXAMPLE.com ")).toEqual({
      user: dana,
      by: "email",
    });
  });
  it("reports the username first: it is refused", () => {
    expect(findExistingUser(users, "dana", "eve@example.com")?.by).toBe("username");
  });
  it("finds nothing for a new user or empty fields", () => {
    expect(findExistingUser(users, "new", "new@example.com")).toBeNull();
    expect(findExistingUser(users, "", "")).toBeNull();
  });
});
