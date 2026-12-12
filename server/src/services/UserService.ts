import type {
  CreatePartyInput,
  CreateUserInput,
  InviteResult,
  InviteUserInput,
  Party,
  PasswordLinkResult,
  PublicUser,
  Role,
  RoleAssignment,
  SetPasswordInput,
  SetupInput,
  SignUpInput,
  UpdateUserInput,
  User,
  UserMembership,
  UserPreferences,
} from "@planning/shared";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AccessService } from "./AccessService.js";
import type { AuditService } from "./AuditService.js";
import { hashPassword } from "../auth/passwords.js";
import {
  newPasswordLink,
  passwordLinkUrl,
  tokenUserId,
  verifyPasswordLink,
} from "../auth/passwordLinks.js";
import type { MailMessage, Mailer } from "../mail/Mailer.js";
import { LogMailer } from "../mail/Mailer.js";
import {
  invitationMail,
  newUserNoticeMail,
  passwordLinkMail,
  signUpMail,
} from "../mail/templates.js";
import { type ServiceContext, mustGet, newMeta, systemContext, touch } from "./support.js";

export interface ExternalIdentity {
  source: "sso" | "ldap";
  username: string;
  displayName: string;
  email: string;
  groups: string[];
}

export function toPublicUser(user: User): PublicUser {
  const { passwordHash, passwordSetup: _omit, ...rest } = user;
  return { ...rest, invitationPending: user.authSource === "local" && !passwordHash };
}

/** Changes for the audit log, which says that the picture changed but does not keep the image. */
function withoutPicture({ picture, ...rest }: Omit<UpdateUserInput, "version">) {
  return picture === undefined ? rest : { ...rest, picture: picture ? "changed" : "removed" };
}

export interface UserServiceOptions {
  passwordMinLength: number;
  roleMapping: Record<string, Role>;
  /** How users sign in: invitations, sign-up and password links are only for "local". */
  authMode?: "local" | "sso" | "ldap";
  /** Self-registration from the sign-in page (`auth.local.allowSignUp`). */
  allowSignUp?: boolean;
  /** How long a set-password link is valid (`auth.local.passwordLinkHours`). */
  passwordLinkHours?: number;
  /** Default: messages go to the server log. */
  mailer?: Mailer;
}

export class UserService {
  private readonly mailer: Mailer;
  private readonly authMode: "local" | "sso" | "ldap";
  private readonly linkHours: number;

  constructor(
    private readonly storage: StorageAdapter,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly options: UserServiceOptions,
  ) {
    this.mailer = options.mailer ?? new LogMailer();
    this.authMode = options.authMode ?? "local";
    this.linkHours = options.passwordLinkHours ?? 72;
  }

  get signUpAllowed(): boolean {
    return this.authMode === "local" && (this.options.allowSignUp ?? false);
  }

  async findByUsername(username: string): Promise<User | null> {
    const [user] = await this.storage.query("user", { username: username.toLowerCase() });
    return user ?? null;
  }

  async get(id: string): Promise<User | null> {
    return this.storage.get("user", id);
  }

  async hasUsers(): Promise<boolean> {
    return (await this.storage.query("user")).length > 0;
  }

  /** Create the first administrator. Only possible while no users exist. */
  async setupFirstAdmin(input: SetupInput): Promise<User> {
    if (await this.hasUsers()) throw new ForbiddenError("Setup has already been completed");
    return this.createLocal(systemContext(), { ...input, isSystemAdmin: true, partyIds: [] });
  }

  async createUser(ctx: ServiceContext, input: CreateUserInput): Promise<User> {
    if (!ctx.user.isSystemAdmin)
      throw new ForbiddenError("Only system administrators can create users");
    return this.createLocal(ctx, input);
  }

  async list(ctx: ServiceContext): Promise<PublicUser[]> {
    void ctx; // every authenticated user may look up others (for role assignment and approvals)
    return (await this.storage.query("user")).map(toPublicUser);
  }

  /** Create or update a user from SSO/LDAP on login; roles follow `auth.roleMapping`. */
  async upsertExternal(identity: ExternalIdentity): Promise<User> {
    const ctx = systemContext();
    const globalRoles = [
      ...new Set(
        identity.groups.flatMap((g) =>
          this.options.roleMapping[g] ? [this.options.roleMapping[g]] : [],
        ),
      ),
    ].sort();
    const existing = await this.findByUsername(identity.username);
    return this.storage.transaction(async (tx) => {
      if (existing) {
        const updated = touch(existing, ctx, {
          displayName: identity.displayName || existing.displayName,
          email: identity.email || existing.email,
          externalGroups: identity.groups,
          globalRoles,
        });
        return tx.save("user", updated);
      }
      const user: User = {
        ...newMeta(ctx),
        username: identity.username.toLowerCase(),
        displayName: identity.displayName || identity.username,
        email: identity.email,
        authSource: identity.source,
        passwordHash: null,
        isSystemAdmin: false,
        globalRoles,
        partyIds: [],
        externalGroups: identity.groups,
      };
      const saved = await tx.save("user", user);
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: user.id,
        action: "create",
        details: { source: identity.source },
      });
      return saved;
    });
  }

  async createParty(ctx: ServiceContext, input: CreatePartyInput): Promise<Party> {
    if (!ctx.user.isSystemAdmin)
      throw new ForbiddenError("Only system administrators can create parties");
    const party: Party = { ...newMeta(ctx), ...input };
    return this.storage.transaction(async (tx) => {
      const saved = await tx.save("party", party);
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "party",
        entityId: party.id,
        action: "create",
      });
      return saved;
    });
  }

  async listParties(): Promise<Party[]> {
    return this.storage.query("party");
  }

  async setUserParties(
    ctx: ServiceContext,
    userId: string,
    partyIds: string[],
  ): Promise<PublicUser> {
    if (!ctx.user.isSystemAdmin)
      throw new ForbiddenError("Only system administrators can change parties");
    return this.storage.transaction(async (tx) => {
      const user = await tx.get("user", userId);
      if (!user) throw new ValidationError(`Unknown user ${userId}`);
      const saved = await tx.save("user", touch(user, ctx, { partyIds }));
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: userId,
        action: "setParties",
        details: { partyIds },
      });
      return toPublicUser(saved);
    });
  }

  /**
   * Create a local user without a password and email a set-password link.
   * System administrators may invite anyone; project administrators invite
   * into a project they administer (`projectId` with a role), in one transaction.
   */
  async invite(ctx: ServiceContext, input: InviteUserInput, appUrl: string): Promise<InviteResult> {
    this.requireLocalAccounts();
    const sysAdmin = ctx.user.isSystemAdmin;
    if (input.isSystemAdmin && !sysAdmin)
      throw new ForbiddenError("Only system administrators can create system administrators");
    let projectName: string | null = null;
    if (input.projectId) {
      await this.access.require(ctx, input.projectId, null, "project.admin");
      projectName = (await mustGet(this.storage, "project", input.projectId)).name;
      if (input.planId) {
        const plan = await mustGet(this.storage, "plan", input.planId);
        if (plan.projectId !== input.projectId)
          throw new ValidationError("Plan belongs to another project");
      }
    } else if (!sysAdmin) {
      throw new ForbiddenError("Choose a project you administer to invite the user into");
    }
    const user = await this.newLocalUser(ctx, input, input.isSystemAdmin);
    const link = newPasswordLink(user.id, this.linkHours);
    user.passwordSetup = link.setup;
    const assignment: RoleAssignment | null = input.projectId
      ? {
          ...newMeta(ctx),
          projectId: input.projectId,
          userId: user.id,
          planId: input.planId,
          role: input.role,
        }
      : null;
    const [saved, savedAssignment] = await this.storage.transaction(async (tx) => {
      const savedUser = await tx.save("user", user);
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: user.id,
        action: "invite",
        details: { username: user.username, email: user.email, projectId: input.projectId },
      });
      if (!assignment) return [savedUser, null] as const;
      const a = await tx.save("roleAssignment", assignment);
      await this.audit.record(tx, ctx, {
        projectId: a.projectId,
        entityType: "roleAssignment",
        entityId: a.id,
        action: "create",
        details: { userId: user.id, planId: a.planId, role: a.role },
      });
      return [savedUser, a] as const;
    });
    const url = passwordLinkUrl(appUrl, link.token);
    const sent = await this.deliver(
      saved,
      url,
      invitationMail({
        ...this.linkMail(saved, url),
        invitedBy: ctx.user.displayName,
        projectName,
      }),
    );
    return { ...sent, user: toPublicUser(saved), assignment: savedAssignment };
  }

  /**
   * Self-registration (local mode with `auth.local.allowSignUp`): the account
   * has no password and no projects until the emailed link is used and an
   * administrator adds it to projects. System administrators are notified.
   */
  async signUp(input: SignUpInput, appUrl: string): Promise<void> {
    if (!this.signUpAllowed) throw new ForbiddenError("Creating accounts is not enabled");
    const ctx = systemContext();
    const user = await this.newLocalUser(ctx, input, false);
    const link = newPasswordLink(user.id, this.linkHours);
    user.passwordSetup = link.setup;
    const saved = await this.storage.transaction(async (tx) => {
      const savedUser = await tx.save("user", user);
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: user.id,
        action: "signUp",
        details: { username: user.username, email: user.email },
      });
      return savedUser;
    });
    const url = passwordLinkUrl(appUrl, link.token);
    const { mailSent, mailError } = await this.deliver(
      saved,
      url,
      signUpMail(this.linkMail(saved, url)),
    );
    await this.notifyAdmins(saved, appUrl);
    if (!mailSent)
      throw new ValidationError(
        `Your account was created, but the email with the link could not be sent (${mailError}). Ask an administrator to send you a new link.`,
      );
  }

  /** A new set-password link for a local user (system administrators); replaces any older link. */
  async sendPasswordLink(
    ctx: ServiceContext,
    userId: string,
    appUrl: string,
  ): Promise<PasswordLinkResult> {
    this.requireLocalAccounts();
    if (!ctx.user.isSystemAdmin)
      throw new ForbiddenError("Only system administrators can send password links");
    const link = newPasswordLink(userId, this.linkHours);
    const saved = await this.storage.transaction(async (tx) => {
      const user = await tx.get("user", userId);
      if (!user) throw new NotFoundError("user", userId);
      if (user.authSource !== "local")
        throw new ValidationError(`${user.displayName} signs in through ${user.authSource}`);
      // A user with a password only gets the link by email (see `deliver`).
      if (user.passwordHash && !user.email)
        throw new ValidationError(
          "The link could not be emailed: the user has no email address; add it with Edit",
        );
      const next = await tx.save("user", touch(user, ctx, { passwordSetup: link.setup }));
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: userId,
        action: "sendPasswordLink",
      });
      return next;
    });
    const url = passwordLinkUrl(appUrl, link.token);
    const mail = saved.passwordHash
      ? passwordLinkMail(this.linkMail(saved, url))
      : invitationMail({
          ...this.linkMail(saved, url),
          invitedBy: ctx.user.displayName,
          projectName: null,
        });
    return this.deliver(saved, url, mail);
  }

  /** Use a set-password link: sets the password and invalidates the link. */
  async setPassword(input: SetPasswordInput): Promise<User> {
    this.requireLocalAccounts();
    const invalid = () =>
      new UnauthorizedError("This link is invalid or has expired. Ask for a new one.");
    const userId = tokenUserId(input.token);
    const user = userId ? await this.storage.get("user", userId) : null;
    if (
      !user ||
      user.authSource !== "local" ||
      !verifyPasswordLink(input.token, user.passwordSetup)
    )
      throw invalid();
    this.checkPassword(input.password);
    const passwordHash = await hashPassword(input.password);
    const ctx: ServiceContext = { user, origin: "UI" };
    return this.storage.transaction(async (tx) => {
      const current = await mustGet(tx, "user", user.id);
      // Used in the meantime (e.g. in another tab): the link is gone.
      if (!verifyPasswordLink(input.token, current.passwordSetup)) throw invalid();
      const saved = await tx.save(
        "user",
        touch(current, ctx, { passwordHash, passwordSetup: null }),
      );
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: user.id,
        action: "setPassword",
      });
      return saved;
    });
  }

  /**
   * Name, email, phone and picture: by the user and by system administrators.
   * The system administrator flag: by system administrators only.
   */
  async update(ctx: ServiceContext, userId: string, input: UpdateUserInput): Promise<PublicUser> {
    if (!ctx.user.isSystemAdmin) {
      if (userId !== ctx.user.id)
        throw new ForbiddenError("Only system administrators can change other users");
      if (input.isSystemAdmin !== undefined)
        throw new ForbiddenError(
          "Only system administrators can change the system administrator flag",
        );
    }
    const { version, ...changes } = input;
    return this.storage.transaction(async (tx) => {
      const user = await tx.get("user", userId);
      if (!user) throw new NotFoundError("user", userId);
      if (user.version !== version) throw new ConflictError("User was changed by someone else");
      if (changes.isSystemAdmin === false && user.isSystemAdmin) {
        const admins = (await tx.query("user")).filter((u) => u.isSystemAdmin);
        if (admins.length <= 1)
          throw new ValidationError("The last system administrator cannot be removed");
      }
      const saved = await tx.save("user", touch(user, ctx, changes));
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: userId,
        action: "update",
        details: withoutPicture(changes),
      });
      return toPublicUser(saved);
    });
  }

  /** Role assignments of all users in the projects the caller can read, with names. */
  async memberships(ctx: ServiceContext): Promise<UserMembership[]> {
    const ids = await this.access.projectIdsFor(ctx.user);
    const result: UserMembership[] = [];
    for (const project of await this.storage.query("project")) {
      if (ids !== "ALL" && !ids.includes(project.id)) continue;
      if (!(await this.access.canDo(ctx, project.id, null, "project.read"))) continue;
      const [assignments, plans] = await Promise.all([
        this.storage.query("roleAssignment", { projectId: project.id }),
        this.storage.query("plan", { projectId: project.id }),
      ]);
      for (const assignment of assignments)
        result.push({
          assignment,
          projectName: project.name,
          planName: assignment.planId
            ? (plans.find((p) => p.id === assignment.planId)?.name ?? null)
            : null,
        });
    }
    return result.sort(
      (a, b) =>
        a.projectName.localeCompare(b.projectName) ||
        (a.planName ?? "").localeCompare(b.planName ?? "") ||
        a.assignment.role.localeCompare(b.assignment.role),
    );
  }

  private requireLocalAccounts(): void {
    if (this.authMode !== "local")
      throw new ForbiddenError(
        `Accounts are managed by ${this.authMode === "sso" ? "single sign-on" : "LDAP"}`,
      );
  }

  private checkPassword(password: string): void {
    if (password.length < this.options.passwordMinLength) {
      throw new ValidationError(
        `Password must be at least ${this.options.passwordMinLength} characters`,
      );
    }
  }

  /** A local user without a password: it is set through the emailed link. */
  private async newLocalUser(
    ctx: ServiceContext,
    input: Pick<InviteUserInput, "username" | "displayName" | "email" | "phone" | "picture">,
    isSystemAdmin: boolean,
  ): Promise<User> {
    const username = input.username.trim().toLowerCase();
    if (await this.findByUsername(username))
      throw new ConflictError(`User '${username}' already exists`);
    return {
      ...newMeta(ctx),
      username,
      displayName: input.displayName,
      email: input.email,
      ...(input.phone && { phone: input.phone }),
      ...(input.picture && { picture: input.picture }),
      authSource: "local",
      passwordHash: null,
      isSystemAdmin,
      globalRoles: [],
      partyIds: [],
      externalGroups: [],
    };
  }

  private linkMail(user: User, url: string) {
    return {
      to: user.email,
      displayName: user.displayName,
      username: user.username,
      url,
      hours: this.linkHours,
    };
  }

  /**
   * Email a link. When it cannot be emailed, the link is handed back only for
   * users without a password: passing it on cannot take over an account that
   * someone already uses. Without a mail server the mail is in the server log,
   * where those who run the server find it.
   */
  private async deliver(user: User, url: string, mail: MailMessage): Promise<PasswordLinkResult> {
    let mailError: string;
    if (!user.email) mailError = "the user has no email address";
    else {
      try {
        await this.mailer.send(mail);
        if (this.mailer.configured) return { mailSent: true, setupUrl: null, mailError: null };
        mailError = "no mail server is configured";
        if (user.passwordHash) return { mailSent: false, setupUrl: null, mailError };
      } catch (err) {
        console.error(`Sending mail to ${user.email} failed:`, err);
        mailError = "sending the email failed";
      }
    }
    if (user.passwordHash) throw new ValidationError(`The link could not be emailed: ${mailError}`);
    return { mailSent: false, setupUrl: url, mailError };
  }

  private async notifyAdmins(user: User, appUrl: string): Promise<void> {
    const admins = (await this.storage.query("user")).filter((u) => u.isSystemAdmin && u.email);
    for (const admin of admins)
      await this.mailer
        .send(newUserNoticeMail(admin.email, user, appUrl))
        .catch((err: unknown) => console.error(`Notifying ${admin.email} failed:`, err));
  }

  /** Store the signed-in user's own UI settings (UI state: not audited, like workspaces). */
  async setPreferences(ctx: ServiceContext, preferences: UserPreferences): Promise<PublicUser> {
    return this.storage.transaction(async (tx) => {
      const user = await tx.get("user", ctx.user.id);
      if (!user) throw new ValidationError(`Unknown user ${ctx.user.id}`);
      return toPublicUser(await tx.save("user", touch(user, ctx, { preferences })));
    });
  }

  private async createLocal(ctx: ServiceContext, input: CreateUserInput): Promise<User> {
    this.checkPassword(input.password);
    const username = input.username.toLowerCase();
    if (await this.findByUsername(username))
      throw new ConflictError(`User '${username}' already exists`);
    const user: User = {
      ...newMeta(ctx),
      username,
      displayName: input.displayName,
      email: input.email,
      authSource: "local",
      passwordHash: await hashPassword(input.password),
      isSystemAdmin: input.isSystemAdmin,
      globalRoles: [],
      partyIds: input.partyIds,
      externalGroups: [],
    };
    return this.storage.transaction(async (tx) => {
      const saved = await tx.save("user", user);
      await this.audit.record(tx, ctx, {
        projectId: null,
        entityType: "user",
        entityId: user.id,
        action: "create",
        details: { username },
      });
      return saved;
    });
  }
}
