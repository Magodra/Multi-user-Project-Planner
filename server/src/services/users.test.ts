/** User administration: invitations, sign-up and set-password links, on both backends. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Project, User } from "@planning/shared";
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from "../domain/errors.js";
import { LocalAuthProvider } from "../auth/LocalAuthProvider.js";
import { MemoryMailer } from "../mail/Mailer.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import { serviceBackends } from "../testing/backends.js";
import { Services, type ServiceOptions } from "./Services.js";
import type { ServiceContext } from "./support.js";

const APP = "https://planning.example.com/";
const ui = (user: User): ServiceContext => ({ user, origin: "UI" });

/** The token from the set-password link in a mail. */
const tokenOf = (text: string): string => {
  const match = /#\/set-password\?token=([^\s"]+)/.exec(text);
  if (!match) throw new Error(`No link in: ${text}`);
  return decodeURIComponent(match[1]!);
};

describe.each(serviceBackends)("user administration on $name", (backend) => {
  let storage: StorageAdapter;
  let cleanup: () => Promise<void>;
  let mailer: MemoryMailer;
  let services: Services;
  let admin: ServiceContext;
  let projectAdmin: ServiceContext;
  let project: Project;
  let other: Project;

  const make = (options: Partial<ServiceOptions> = {}) =>
    new Services(storage, {
      passwordMinLength: 8,
      roleMapping: {},
      allowSignUp: true,
      mailer,
      ...options,
    });

  beforeEach(async () => {
    ({ storage, cleanup } = await backend.create());
    mailer = new MemoryMailer();
    services = make();
    admin = ui(
      await services.users.setupFirstAdmin({
        username: "admin",
        displayName: "Admin",
        email: "admin@example.com",
        password: "secret123",
      }),
    );
    const pa = await services.users.createUser(admin, {
      username: "pa",
      displayName: "Project Admin",
      email: "",
      password: "secret123",
      isSystemAdmin: false,
      partyIds: [],
    });
    projectAdmin = ui(pa);
    const base = { projectType: "", description: "", parentProjectId: null };
    project = await services.projects.create(admin, { name: "Apollo", ...base });
    other = await services.projects.create(admin, { name: "Gemini", ...base });
    await services.projects.assignRole(admin, project.id, {
      userId: pa.id,
      planId: null,
      role: "ADMIN",
    });
  });
  afterEach(async () => cleanup());

  const invitee = { username: "Dana", displayName: "Dana", email: "dana@example.com" };
  const login = (username: string, password: string) =>
    new LocalAuthProvider(services.users).login(username, password);

  it("invites a user into a project; the emailed link sets the password once", async () => {
    const result = await services.users.invite(
      projectAdmin,
      { ...invitee, isSystemAdmin: false, projectId: project.id, planId: null, role: "EDITOR" },
      APP,
    );
    expect(result).toMatchObject({ mailSent: true, setupUrl: null, mailError: null });
    expect(result.user).toMatchObject({ username: "dana", invitationPending: true });
    expect(result.user).not.toHaveProperty("passwordSetup");
    expect(result.assignment).toMatchObject({ projectId: project.id, role: "EDITOR", version: 1 });
    const roles = await services.access.roles(
      (await services.users.get(result.user.id))!,
      project.id,
      null,
    );
    expect(roles).toEqual(["EDITOR"]);

    expect(mailer.sent).toHaveLength(1);
    const mail = mailer.sent[0]!;
    expect(mail.to).toBe("dana@example.com");
    expect(mail.text).toContain('Project Admin has invited you to the project "Apollo"');
    expect(mail.text).toContain(`${APP}#/set-password?token=`);

    // No password yet: cannot sign in.
    await expect(login("dana", "anything")).rejects.toThrow(UnauthorizedError);
    const token = tokenOf(mail.text);
    await expect(services.users.setPassword({ token, password: "short" })).rejects.toThrow(
      ValidationError,
    );
    const user = await services.users.setPassword({ token, password: "dana-password" });
    expect(user.passwordSetup).toBeNull();
    expect((await login("dana", "dana-password")).id).toBe(user.id);
    // The link works only once.
    await expect(services.users.setPassword({ token, password: "another-pass" })).rejects.toThrow(
      UnauthorizedError,
    );
    // Only the hash of the link is stored.
    const stored = JSON.stringify(await storage.get("user", user.id));
    expect(stored).not.toContain(token.split(".")[1]);
  });

  it("refuses wrong, tampered and expired links", async () => {
    const { user } = await services.users.invite(
      admin,
      { ...invitee, isSystemAdmin: false, projectId: null, planId: null, role: "VIEWER" },
      APP,
    );
    const token = tokenOf(mailer.sent[0]!.text);
    for (const bad of ["nonsense", `${user.id}.wrong`, `other.${token.split(".")[1]}`])
      await expect(
        services.users.setPassword({ token: bad, password: "long-enough" }),
      ).rejects.toThrow(UnauthorizedError);
    const stored = (await storage.get("user", user.id))!;
    await storage.save("user", {
      ...stored,
      passwordSetup: { ...stored.passwordSetup!, expiresAt: "2000-01-01T00:00:00.000Z" },
    });
    await expect(services.users.setPassword({ token, password: "long-enough" })).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it("limits who may invite, and where", async () => {
    const input = { ...invitee, isSystemAdmin: false, planId: null, role: "VIEWER" as const };
    // Project admins must invite into a project they administer.
    await expect(
      services.users.invite(projectAdmin, { ...input, projectId: null }, APP),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      services.users.invite(projectAdmin, { ...input, projectId: other.id }, APP),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      services.users.invite(
        projectAdmin,
        { ...input, projectId: project.id, isSystemAdmin: true },
        APP,
      ),
    ).rejects.toThrow(ForbiddenError);
    // Nothing was created by the refused calls.
    expect(await services.users.findByUsername("dana")).toBeNull();
    // A plan of another project is refused.
    const plan = await services.plans.create(admin, other.id, {
      name: "P",
      planType: "internal",
      description: "",
      ownerPartyId: null,
    });
    await expect(
      services.users.invite(admin, { ...input, projectId: project.id, planId: plan.id }, APP),
    ).rejects.toThrow(ValidationError);
    // System admins may invite without a project; usernames stay unique.
    await services.users.invite(admin, { ...input, projectId: null }, APP);
    await expect(
      services.users.invite(admin, { ...input, username: "DANA", projectId: null }, APP),
    ).rejects.toThrow(ConflictError);
  });

  it("hands the link back when it cannot be emailed, only to set a first password", async () => {
    services = make({ mailer: undefined }); // log only: no mail server configured
    const result = await services.users.invite(
      admin,
      { ...invitee, isSystemAdmin: false, projectId: null, planId: null, role: "VIEWER" },
      APP,
    );
    expect(result.mailSent).toBe(false);
    expect(result.mailError).toBe("no mail server is configured");
    const user = await services.users.setPassword({
      token: tokenOf(result.setupUrl!),
      password: "dana-password",
    });
    // Once the user has a password, a new link is only sent by email.
    await expect(services.users.sendPasswordLink(admin, user.id, APP)).rejects.toThrow(
      "no mail server is configured",
    );
    expect((await storage.get("user", user.id))!.passwordSetup).toBeNull();
  });

  it("sends a new password link that replaces the old one (system admins)", async () => {
    const { user } = await services.users.invite(
      admin,
      { ...invitee, isSystemAdmin: false, projectId: null, planId: null, role: "VIEWER" },
      APP,
    );
    const first = tokenOf(mailer.sent[0]!.text);
    await expect(services.users.sendPasswordLink(projectAdmin, user.id, APP)).rejects.toThrow(
      ForbiddenError,
    );
    expect(await services.users.sendPasswordLink(admin, user.id, APP)).toMatchObject({
      mailSent: true,
    });
    const second = tokenOf(mailer.sent[1]!.text);
    await expect(
      services.users.setPassword({ token: first, password: "long-enough" }),
    ).rejects.toThrow(UnauthorizedError);
    await services.users.setPassword({ token: second, password: "long-enough" });
    // A user with a password gets a "set a new password" mail.
    await services.users.sendPasswordLink(admin, user.id, APP);
    expect(mailer.sent[2]!.subject).toBe("Set your Project Planner password");
  });

  it("lets people sign up when enabled; admins are told and connect them to projects", async () => {
    await services.users.signUp(invitee, APP);
    const dana = (await services.users.findByUsername("dana"))!;
    expect(dana).toMatchObject({ isSystemAdmin: false, passwordHash: null });
    expect(await services.access.projectIdsFor(dana)).toEqual([]);
    expect(mailer.sent.map((m) => m.to)).toEqual(["dana@example.com", "admin@example.com"]);
    expect(mailer.sent[1]!.text).toContain("Dana (dana, dana@example.com) has created an account");
    await services.users.setPassword({
      token: tokenOf(mailer.sent[0]!.text),
      password: "dana-pass",
    });
    await services.projects.assignRole(projectAdmin, project.id, {
      userId: dana.id,
      planId: null,
      role: "VIEWER",
    });
    expect(await services.access.projectIdsFor((await services.users.get(dana.id))!)).toEqual([
      project.id,
    ]);
    await expect(services.users.signUp(invitee, APP)).rejects.toThrow(ConflictError);

    services = make({ allowSignUp: false });
    expect(services.users.signUpAllowed).toBe(false);
    await expect(services.users.signUp({ ...invitee, username: "eve" }, APP)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("only offers local accounts in local mode", async () => {
    services = make({ authMode: "ldap" });
    expect(services.users.signUpAllowed).toBe(false);
    await expect(
      services.users.invite(
        admin,
        { ...invitee, isSystemAdmin: false, projectId: null, planId: null, role: "VIEWER" },
        APP,
      ),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      services.users.setPassword({ token: "x.y", password: "long-enough" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("updates users and keeps at least one system administrator", async () => {
    const me = (await services.users.get(admin.user.id))!;
    await expect(
      services.users.update(projectAdmin, me.id, { version: me.version, displayName: "X" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      services.users.update(admin, me.id, { version: me.version, isSystemAdmin: false }),
    ).rejects.toThrow("last system administrator");
    const pa = (await services.users.get(projectAdmin.user.id))!;
    const updated = await services.users.update(admin, pa.id, {
      version: pa.version,
      isSystemAdmin: true,
      email: "pa@example.com",
    });
    expect(updated).toMatchObject({ isSystemAdmin: true, email: "pa@example.com" });
    await expect(
      services.users.update(admin, pa.id, { version: pa.version, displayName: "Stale" }),
    ).rejects.toThrow(ConflictError);
    // Now there are two: one can step down.
    await services.users.update(admin, me.id, { version: me.version, isSystemAdmin: false });
  });

  it("lists memberships only in projects the caller can read", async () => {
    await services.projects.assignRole(admin, other.id, {
      userId: projectAdmin.user.id,
      planId: null,
      role: "VIEWER",
    });
    const outsider = ui(
      await services.users.createUser(admin, {
        username: "out",
        displayName: "Out",
        email: "",
        password: "secret123",
        isSystemAdmin: false,
        partyIds: [],
      }),
    );
    await services.projects.assignRole(admin, other.id, {
      userId: outsider.user.id,
      planId: null,
      role: "EDITOR",
    });
    const all = await services.users.memberships(admin);
    expect(all.map((m) => [m.projectName, m.assignment.role])).toEqual(
      expect.arrayContaining([
        ["Apollo", "ADMIN"],
        ["Gemini", "VIEWER"],
        ["Gemini", "EDITOR"],
      ]),
    );
    const seenByOutsider = await services.users.memberships(outsider);
    expect(seenByOutsider.every((m) => m.projectName === "Gemini")).toBe(true);
  });
});
