# CLAUDE.md — Multi-user Project Planning System (MUPPS)

This file gives Claude (and developers) context for working in this repository. Read all of it before making changes.

## 1. Purpose

A web-based, multi-user project planning system in which a project can have a **user-defined number of plans** (e.g. contract/external plan, internal plans, internal reporting plans, etc.). Plans contain **tasks**, can be **baselined**  multiple times, support **branching** of historical and future versions, and have an **approval workflow** for moving **tasks** from estimated → current → agreed.

The user interface is an HTML page with Gantt charts, timelines and a calendar views. Data is stored through one of two backends: **files** or an **SQL database**, selected in a configuration file.

## 2. Architecture

```
┌───────────────────────────────┐
│  Client (HTML + JS/TS)        │  Gantt, timelines, calendars, reports
└──────────────┬────────────────┘
               │ REST/JSON (+ WebSocket for live updates)
┌──────────────▼────────────────┐
│  Application server           │  Business logic, approvals, access control
│  └─ StorageAdapter (interface)│
│      ├─ FileAdapter           │  JSON files on disk
│      └─ SqlAdapter            │  PostgreSQL / SQLite / SQL Server / MariaDB
└───────────────────────────────┘
```

- **All business logic lives in the server**, not in the client and not in the adapters. Adapters only store and retrieve.
- **The server is written in Node.js with TypeScript** (strict mode). Shared types in `/shared` are TypeScript and used by both client and server.
- **The client is written in React with TypeScript** (strict mode, function components and hooks). Third-party UI components that manage their own DOM (e.g. the Gantt) are wrapped in a React component that owns the instance and syncs it with React state.
- **Client libraries**:
  - **Dockview** — multi-panel workspace (dockable, resizable, tabbed panels). The panel layout is serialised and stored as a Workspace. Since v8 the React binding is the `dockview-react` package (`dockview` itself is framework-agnostic).
  - **FullCalendar (MIT core only)** — calendar view, v6.1 with the standard `daygrid`, `timegrid` and `multimonth` plugins. Do not use FullCalendar Premium plugins.
  - **dnd-kit** — dragging tasks/milestones from plans into timelines and other plans, including between Dockview panels.
  - **DHTMLX Gantt Community Edition** — Gantt view (see §7).
  - **ar-timeline-view** — timeline view (see §7), used through its React wrapper in events-only mode (no `api_url`), so every change is saved through our REST API.
- A browser cannot safely write shared files for multiple users at once; a thin server is therefore used for the file backend as well.
- The client must never know which backend is in use.

### MCP interface

The backend exposes a **Model Context Protocol (MCP) server** alongside the REST API, so AI assistants and agents can read and work with plans.

- Implemented with the official TypeScript SDK (`@modelcontextprotocol/sdk`) in `/server/mcp`, served over Streamable HTTP at `mcp.path` on the same Node server. Enabled/disabled in `config.json`.
- **MCP is a thin layer over `/server/services`**, exactly like the REST API. No business logic, storage access or access-control decisions in `/server/mcp`.
- **Every MCP call runs as an authenticated user** using the configured auth mode (local, SSO, LDAP), with the same roles and permissions as the UI. Calls are written to the AuditLog and marked as coming from MCP.
- **MCP OAuth** (`mcp.oauth`, off by default): the server is also an OAuth 2.1 authorization server for MCP clients such as the ChatGPT app. Implementation: `/server/auth/oauth`.
  - **SDK router:** the MCP SDK's `mcpAuthRouter` serves discovery metadata (RFC 8414, RFC 9728), dynamic client registration (RFC 7591), `/authorize`, `/token` (PKCE S256) and `/revoke`. It is mounted before our CORS and origin checks.
  - **Our provider:** `PlannerOAuthProvider` renders a standalone sign-in and consent page and signs the user in with the configured auth mode. Local and LDAP use a password form; SSO goes through the identity provider, which carries a context through the redirect.
  - **Tokens:** access tokens are bound to the MCP endpoint (RFC 8707 `resource`), short-lived, and paired with refresh tokens that rotate on every use.
  - **Storage:** codes and tokens are kept in memory, like UI sessions. Registered clients are stored (entity `oauthClient`).
  - **401 responses** from `/mcp` carry `WWW-Authenticate` with the resource metadata URL, so clients can discover how to sign in.
  - **Session tokens** from `/api/auth/login` keep working at `/mcp`, for API clients that send a fixed bearer token.
- **Tools** (initial set): list projects and plans; get plan items, dependencies and links; create/update/move/reorder/indent/outdent tasks; set predecessors; set the progress of tasks and work packages; propose changes to external tasks on AGREEMENT references; create and compare baselines; create ChangeRequests; list pending approvals; run a ReportDefinition.
- **Resources**: read-only views of projects, plans, baselines and report definitions, addressed by URI (e.g. `planning://project/{id}/plan/{id}`).
- Tool inputs and outputs are typed with the shared types in `/shared` and validated with schemas (zod).
- Changes made through MCP go through the same acceptance workflow as the UI: an agent can propose and create ChangeRequests, but locked baselines stay immutable.
- **Approvals are UI only.** Approving, rejecting or accepting a ChangeRequest (including moves to Current or Agreed) cannot be done through MCP. Do not add MCP tools for this; the service layer must also reject approval calls that originate from MCP.
- MCP tools are covered by the same tests as the services they call, plus contract tests for tool schemas.

### Client deployment modes

The built client must work in two ways **from the same build output**:

1. **Hosted** — served by the Node server or any web server (`https://…/index.html`).
2. **Opened from the file system** — the user opens `index.html` directly (`file://…/index.html`).

In both modes the client talks to the application server over HTTP; opening from file only removes the need to host the client, not the server.

Rules that make `file://` work:

- **Single-file build**: Vite with `vite-plugin-singlefile` inlines all JS and CSS into `index.html`. Use `base: "./"`. **No code splitting or dynamic `import()`**, no web workers loaded from separate files — browsers block these on `file://`.
- **Assets** (icons, fonts) are inlined or embedded; no runtime fetches of files next to `index.html`.
- **Client configuration** lives in `client-config.js` next to `index.html`, loaded with a classic `<script src="client-config.js">` (works on `file://`, unlike `fetch`). It sets:
  ```js
  window.PLANNING_CLIENT_CONFIG = {
    apiUrl: "https://planning.example.com"   // empty/omitted when hosted by the server = same origin
  };
  ```
  The client reads this once at startup; never hard-code the server URL.
  `apiUrl` must be `https://`, except for the local machine (`localhost`, `127.x.x.x`, `[::1]`): otherwise the client shows the reason on the sign-in page and sends no requests or WebSocket connections (`apiUrlError` in `client/src/apiUrlCheck.ts`, applied through `configError`).
- **Routing**: use hash-based routing (`HashRouter`), since there is no server to rewrite paths on `file://`.
- **Auth in file mode**: cookies are not usable from `file://`, so the client uses bearer tokens (`Authorization` header) in both modes. Tokens are kept in memory; `localStorage` on `file://` is shared by all local files and must not hold tokens.
- **CORS**: the server allows the configured hosted origins. Requests from `file://` arrive with `Origin: null`; allowing them is controlled by `server.allowFileClient` in `config.json` (off by default) and requires bearer-token auth.
- **SSO** uses browser redirects, which cannot return to a `file://` page. In file mode, use local or LDAP login; SSO is supported in hosted mode.
- E2E tests (Playwright) run the main flows in **both** modes.

### Configuration file (`config.json`)

```json
{
  "backend": "file",            // "file" | "sql"
  "file": {
    "path": "./data"
  },
  "sql": {
    "dialect": "postgres",       // "postgres" | "sqlite" | "mssql" | "mariadb"
    "connectionString": "postgres://user:pass@host:5432/planning"
  },
  "server": {
    "port": 8080,
    "allowedOrigins": ["https://planning.example.com"],
    "allowFileClient": false,    // allow clients opened from file:// (Origin: null)
    "trustProxy": false,         // true behind a reverse proxy (e.g. for HTTPS)
    "publicUrl": "https://planning.example.com/"  // optional: client URL in emailed links
  },
  "mcp": {
    "enabled": true,
    "path": "/mcp",              // Streamable HTTP endpoint on the same server
    "oauth": {
      "enabled": false,          // OAuth 2.1 for MCP clients (e.g. the ChatGPT app)
      "issuerUrl": "https://planning.example.com",  // public HTTPS URL of this server
      "accessTokenMinutes": 60,
      "refreshTokenDays": 30
    }
  },
  "mail": {                      // optional: without it, mails go to the server log
    "smtp": "smtps://user:${SMTP_PASSWORD}@smtp.example.com:465",  // or smtp://…:587 (STARTTLS)
    "from": "Project Planner <planner@example.com>"
  },
  "auth": {
    "mode": "local",             // "local" | "sso" | "ldap"
    "local": {
      "passwordMinLength": 12,
      "sessionTimeoutMinutes": 480,
      "allowSignUp": false,      // sign-in page offers "Create an account"
      "passwordLinkHours": 72    // validity of set-password links
    },
    "sso": {
      "protocol": "oidc",        // "oidc" | "saml"
      "issuer": "https://login.example.com",
      "clientId": "planning",
      "clientSecret": "${SSO_CLIENT_SECRET}",
      "redirectUri": "https://planning.example.com/auth/callback",
      "groupClaim": "groups"     // used for mapping to roles
    },
    "ldap": {
      "url": "ldaps://ldap.example.com:636",
      "bindDn": "cn=svc-planning,ou=services,dc=example,dc=com",
      "bindPassword": "${LDAP_BIND_PASSWORD}",
      "userSearchBase": "ou=users,dc=example,dc=com",
      "userFilter": "(uid={username})",
      "groupSearchBase": "ou=groups,dc=example,dc=com"
    },
    "roleMapping": {             // optional: external group → project role
      "planning-admins": "ADMIN"
    }
  }
}
```

- The server reads `config.json` at startup. The path can be overridden with the environment variable `PLANNING_CONFIG`.
- Secrets (passwords in the connection string, SSO client secret, LDAP bind password) must be loadable from environment variables (`${VAR}` syntax) and never committed.
- Authentication is selected with `auth.mode`; only the section for the selected mode is required. Each mode is implemented as an `AuthProvider` behind a common interface in `/server/auth`, so the rest of the server is independent of the mode.
- For SSO and LDAP, users are created in the system on first login. `roleMapping` can assign roles from external groups; roles can also be managed in the system.

### Local accounts, invitations and email

- **Invitations** (`UserService.invite`, `POST /api/users/invite`; local mode only; "+ User" on the Users page opens `UserDialog` without a user, with the first project, plan and role; "+ User" in the Members panel opens it for that project; it warns when the username (refused) or email ("Invite anyway") belongs to an existing user, `findExistingUser`):
  - Creates a local user without a password and emails a **set-password link**.
  - System administrators may invite anyone, also without a project, and may make the new user a system administrator.
  - Project administrators invite only into a project they administer, with a role. The user and the role assignment are saved in one transaction.
- **Sign-up** (`auth.local.allowSignUp`, off by default; `POST /api/auth/signup`): the sign-in page offers "Create an account". The account has no password and no projects until the link is used and an administrator adds it to projects. System administrators get a notice email.
- **Set-password links** (`/server/auth/passwordLinks.ts`):
  - The token is `<userId>.<secret>`. Only a SHA-256 hash of the secret is stored on the user (`User.passwordSetup`, never sent to clients).
  - A link is valid for `passwordLinkHours`, can be used once, and a new link replaces the old one.
  - Using it (`POST /api/auth/set-password`, client route `#/set-password?token=…`) sets the password and signs the user in.
  - System administrators send new links from the Users page (`POST /api/users/:id/password-link`).
- **Link URL**: `server.publicUrl`, otherwise the request's `Origin`, otherwise this server (`appUrlOf`). Clients opened from `file://` send `Origin: null`, so set `publicUrl` when the server does not host the client.
- **Mail** (`/server/mail`): `mail.smtp` sends through nodemailer (`SmtpMailer`). Without `mail`, messages are written to the server log (`LogMailer`). Tests use `MemoryMailer`.
- **When a link cannot be emailed** (no mail server, no address, or sending failed), the API returns it to the administrator (`PasswordLinkResult.setupUrl`) to pass on. This happens only for users who have no password yet, so a link cannot be used to take over an account in use. For a user with a password and no mail server, the mail is only in the server log (`setupUrl` is null, `mailSent` false).
- **Users page** (`#/users`, system and project administrators): lists users with their memberships. Administrators add and remove roles in projects they administer. System administrators can also edit a user (`UserDialog`, `PATCH /api/users/:id`: picture, name, email, phone, system-administrator flag; the last system administrator cannot be removed). `PublicUser.invitationPending` marks local users who have not set a password yet.
- **Page tabs** (`components/PageHeader.tsx`): the projects page, the Users page and the workspace share one top bar, `PageHeader`: the tabs Projects and Users (Users only for system and project administrators) and, in the workspace, the open project on the left, the profile button and Sign out on the right. `Page` adds the scrolling content below it for the two pages; the workspace passes its menus as children.
- **Own profile** (`components/ProfileButton.tsx`): the user's name at the top of the projects page, the Users page and the workspace opens the same `UserDialog`. `UserService.update` lets users change their own picture, name, email and phone; only system administrators change other users or the system-administrator flag.
- **Profile picture** (`User.picture`): a data URL on the user (JPEG, PNG or WebP, at most 150,000 characters, `userPictureSchema`), because user lists carry it and `file://` clients cannot load authenticated image URLs. The client crops and scales it to 160 px (`userPicture.ts`). The AuditLog records only that it changed. `UserAvatar` shows it, or the initials.

## 3. Folder structure

```
/client
  index.html, vite.config.ts, public/client-config.js
  /src
    /views         gantt/ (GanttAdapter = all DHTMLX code), timeline/ (layout.ts = conversion to ar-timeline-view), calendar/, reports/,
                   approvals/ (inbox, baselines & change requests), project/ (plans and subprojects, members, metrics/ = metric widgets),
                   wbs/ (WBS and activity network panels), products/ (Products panel, product and view dialogs, links section),
                   organization/ (org chart panel, position form, organization and departments dialogs)
    /components    shared UI components and status badges
    /workspace     Dockview workspace, panel registry, project data + live updates
    /api           REST client (bearer token in memory) and WebSocket client
    /auth, /pages  login (local/LDAP/SSO), sign-up and set-password, projects list, users
  /vendor-patches  (empty — library patches only if unavoidable)
/server
  /src
    /domain        business rules (pure logic, no I/O) + errors
    /services      one service per area; workflow.ts holds steps shared by items and approvals
    /api           REST endpoints (Express 5)
    /mcp           MCP server (tools and resources over the same services)
    /auth          AuthProvider interface + local, OIDC (sso), LDAP providers; sessions; set-password links
    /mail          outgoing email (SMTP via nodemailer, or the server log) and mail templates
    /realtime      WebSocket live updates
    /storage       StorageAdapter.ts, contract.test.ts, /file FileAdapter, /sql SqlAdapter + migrations
    /config        config.json loading and validation
    /testing       test backends and fixtures (not shipped)
  /scripts         migrate, migrate:make
/shared/src        types, zod schemas, API shapes, /time, /domain (getItemKind)
/tests/e2e         Playwright (hosted + file:// projects)
/tests/docs        script that plays docs/tutorial.md and saves its pictures (fixed clock, own server on port 8182)
/docs              getting started, tutorial, user guide, server administration (keep in step with features)
config.example.json, config.dev.json
```

Unit and integration tests live next to the code as `*.test.ts`.

## 4. Domain model

### Core entities

| Entity | Description |
|---|---|
| **Project** | Top level. Has many plans, users and roles. Has a name, a free-text project type, a description and an active flag. Projects form a hierarchy through `parentProjectId` (null = top level). |
| **Plan** | User-defined type (contract, internal, reporting, …). Belongs to one project. May have an owning/responsible party, and its own `workingDays` (see §5). |
| **Task** | The single item entity in a plan. Has a per-plan task ID (`taskNumber`) and a position among its siblings (`sortOrder`). Its kind (task, milestone, activity) is derived, not stored — see "Task kinds" below. |
| **Ownership** | A Task is either **internal** (lives only in one plan) or **external** (owned by one plan, can be used in several). |
| **TaskReference** | Use of an external item in another plan. Points to the owner item; holds no copy of its name or dates. Has its own place in the recipient plan's hierarchy (`parentId`, `sortOrder`). |
| **PlanLink** | The link type of one reference (an external task used in another plan): **MONITOR** or **AGREEMENT**, plus optional extra approving parties. A reference without a link is MONITOR. |
| **Dependency** | Dependency between items (FS, SS, FF, SF + lag in `lagUnit`; negative lag = lead). Belongs to one plan (`planId`) in which both tasks are shown: own tasks or external tasks used there, also from other projects of the tree. |
| **Baseline** | Snapshot of a plan. Has a type, a parent (for branching) and settings. |
| **BaselineDefinition** | Configuration of a baseline type (see §6). |
| **ChangeRequest** | Proposed change/acceptance that requires approval. |
| **Approval** | One party's approval/rejection of a ChangeRequest. |
| **Timeline** | User-defined timeline that items are dragged into. |
| **Workspace/View** | The user's layout of open panels (plans, timelines, calendars), per user and project, plus `viewState` (UI state outside the panel layout, e.g. which projects are expanded in the Project panel's structure tree, its `metricWidgets`, and `taskPlanId`, the plan last chosen for a work package's new task). |
| **ReportDefinition** | Saved report that can be run repeatedly: a name and an ordered list of elements (see §8). |
| **User / Role / Party** | Users, roles per project/plan, and parties (organisations/teams) that approve. A user has an optional `phone` and `picture` (see §2), `preferences` (own UI settings kept across sign-ins, e.g. the projects page's expanded projects) and, while a set-password link is open, `passwordSetup` (hash + expiry; see §2). |
| **AuditLog** | Immutable log of all changes and approvals. |
| **Product / ProductLink / ProductView** | Products of a project with their configuration identifiers; their use (input) and production (output) by WBS elements and tasks; saved product filters. See §15. |
| **Organization / OrgPosition / Department** | Organization charts of a project, their positions (held by project members) and the project's departments. See §17. |

### Task kinds

There is one item entity, the **Task**. Its kind follows from its data:

| Kind | Rule |
|---|---|
| **Milestone** | A task with zero duration. |
| **Activity** | A task with one or more subtasks. Its start, end and duration span its subtasks. |
| **Task** | A task with non-zero duration and no subtasks. |

- The kind is computed (e.g. `getItemKind(task)` in `/server/domain`, shared with the client), never stored as a separate field, so it cannot get out of sync.
- Setting a task's duration to zero makes it a milestone; adding a subtask makes it an activity. A milestone cannot have subtasks.
- Activity dates are rolled up from subtasks and are not edited directly.
- **Progress** (`Task.progress`, percent done 0–100, missing = 0; `/shared/domain/progress.ts`): set on tasks in the task dialog (`ProgressField`: a number and quick buttons 0/25/50/75/100%), `update_task`/`set_task_progress` (MCP), `ItemService.setProgress`. An activity's is rolled up with its dates (`rollUpActivities`): the mean of its subtasks and the external tasks placed under it, weighted by length (end − start; milestones count only when nothing has a length), so it is refused on activities. Progress is not a schedule change: it applies at once also under AGREEMENT, and open requests stay. The Gantt draws it as the bar's darker part, also in reports.

### Project hierarchy

- A project's parent can be changed, but never to itself or one of its own subprojects (`assertValidProjectParent`).
- Creating a subproject, or moving a project under another one, requires `project.admin` on the child **and** on the new parent.
- **+ Project** opens `ProjectDialog` (also used for editing) at the top of the projects page (parent default: none, a top-level project) and of the Project panel (parent default: the current project; shown to its administrators).
- The projects page shows the hierarchy as an expandable tree, collapsed by default. The expanded projects are stored in the user's profile (`User.preferences.expandedProjectIds`, `PUT /api/users/me/preferences`; UI state, not audited), so they are the same after signing in again. Creating a subproject or moving a project expands the tree down to it.
- **Inactive** projects keep all their data and stay fully usable; the projects page hides them, together with all their subprojects (active or not), unless "Show inactive projects" is checked. Deactivating a project does not change its subprojects' own active flag.
- Projects stored before these fields existed read as top-level, untyped and active (`normalizeProject`).

### Task IDs, order and predecessors

- **Task ID** (`taskNumber`): assigned per plan when a task is created (highest + 1). An external task used in a plan gets a **local** ID there (`PlanItemReference.taskNumber`) from the same sequence, so it can be used in predecessor notation. It never changes when tasks are moved and is never reused after a delete, so predecessor references stay valid. Tasks stored before IDs existed are numbered after the highest ID in creation order (`missingTaskNumbers`), in the plan view and persistently on the next task creation in that plan.
- **Order**: tasks are moved one place up or down among their siblings (`ItemService.reorder`). Order is not part of the schedule: reordering does not supersede ChangeRequests or reset agreement states.
- **Indent / outdent** (`ItemService.changeLevel`, `changeReferenceLevel`; rule in `changeLevel` in `/server/domain/items`): indent makes a task or reference the last subtask of the sibling above it, which must be an own task and not a milestone; outdent moves it one level up, right after its old parent. It is a move in the hierarchy (activity dates roll up, open ChangeRequests on the task are superseded), and it is refused when the task would end up under a task it is linked to.
- **Predecessor notation** (`/shared/domain/predecessors`): entries separated by `;` or `,`, each `<task ID>[FS|SS|FF|SF][±<lag><unit>]`, e.g. `4FS+3d; 2SS-1w; 7`. The type defaults to FS; units are `h`, `d`, `w`, `mo`, `y`; without a unit the lag is in the successor's granularity. A negative lag is a lead.
- `ItemService.setPredecessors` replaces a task's predecessors **in one plan** (default: the task's own plan; for an external task, pass the plan using it) in one transaction. Only that plan's own dependencies are replaced; links of other plans (e.g. the owner's) are shown but kept.
- A dependency **belongs to a plan** (`planId`): both tasks must be shown there, it is stored in that plan's project, and that plan's editors manage it. Links between a plan's own tasks and external tasks therefore work across projects of the tree. Plan views show every link between their shown tasks, also the owners' own. Removing an external task from a plan removes that plan's links to it. Dependencies stored before `planId` existed belong to the successor's plan (`normalizeDependency`).
- **Dependency checks** (`checkDependency`, reported in `PlanView.dependencyIssues`): a successor that starts (FS, SS) or finishes (FF, SF) before the predecessor's end/start plus lag is flagged. Its link is drawn red and it gets a ⚠ DEP badge with the explanation; later starts (slack) are fine. Lag is **working time** on the plan's calendar (`addWorkingLag` in `/shared/time`): hours and days skip non-working hours, weekends and holidays, a week is the calendar's working days per week, months and years are calendar units. After a task ending on a Friday, FS+2d allows a start on Wednesday and FS−2d on Thursday. Nothing is moved automatically (see §13). The Project panel's structure tree shows the number of problems per plan (tooltip: the list) and per project including its subprojects (`PlanService.dependencyIssues`, `GET /api/projects/:id/dependency-issues`).
- Dependencies may not form a loop, and a task cannot be linked to its own activity or subtasks (`/server/domain/dependencies`). Both apply to links drawn in the Gantt as well.
- Dependencies stored before `lagUnit` existed read with the successor's granularity (`normalizeDependency`).

### Editing and deleting plans

- A plan's name, type, description and working days are edited from the Project panel's structure tree (Edit → plan dialog); open panels of the plan are retitled.
- **Deleting a plan** (`PlanService.delete`, after confirmation, plan owners and admins) is permanent and refused while (`assertPlanDeletable`):
  - its tasks are used in other plans;
  - change requests involving it are open;
  - it has locked baselines, because accepted history is never removed.
- Otherwise the plan's own data goes with it: tasks and their dependencies, its references to other plans' tasks (with their links), unlocked baselines, its resolved change requests with their approvals, and plan-specific role assignments. Timelines and reports drop the plan; the AuditLog keeps a `delete` entry listing the deleted tasks' ids. Open panels of the plan are closed.

### Internal vs. external items

- **Internal**: visible and editable only within its own plan.
- **External**: has one **owner plan** and one or more **recipient plans** via `TaskReference`.
  - Changes are always made in the owner plan.
  - Recipient plans always see the owner's current values (live), but can compare against their own agreed baseline.
  - In the recipient plan a reference is placed among the local tasks: under a local task (`parentId`) or at the top level, ordered together with the tasks (`sortOrder` is shared). A local task with references under it is an activity and rolls up their dates; when the owner changes the task, recipient plans that placed it under an activity are rolled up too (`rollUpPlan`). A milestone cannot hold references.
  - **The owner's schedule changes under AGREEMENT**: when a task is used under AGREEMENT in other plans, a change to its dates, duration or unit in the owner plan (dragging, dialog, REST or MCP) is not applied. It creates a `PROPOSE_TASK_CHANGE` raised by the owner plan, with one Approval per using plan under AGREEMENT and per extra party on the link (`usingPlanApprovals`, approvers of that plan's Estimated definition). When all approve it is applied; a rejection changes nothing. Name, notes, ownership and hierarchy apply at once. A newer proposal from the owner replaces the older one. If a using plan removes the task or downgrades to MONITOR, the owner's open proposal is superseded. An activity with such tasks (or that is used so itself) cannot be moved as a whole. Tasks only used under MONITOR, and internal tasks, move at once.
  - Name, start, duration and unit always come from the owner's task. In the recipient plan it is shown as "Name (from Owner plan)" (`ResolvedReference.ownerPlanName`). On a **MONITOR** reference they cannot be changed in the recipient plan. On an **AGREEMENT** reference a local change (dialog or dragging the bar) creates a ChangeRequest of kind `PROPOSE_TASK_CHANGE` with one Approval for the owner plan (approvers of the Estimated definition). Approval applies the values to the owner's task; rejection changes nothing. A newer proposal from the same plan, or a change applied to the task by its owner, supersedes it.

### Link types (per PlanLink)

| Type | Behaviour |
|---|---|
| **MONITOR** | Recipient sees changes and receives notifications/variance markers. No approval required. |
| **AGREEMENT** | Changes affecting agreed values require approval from **all** parties to the link before they become *agreed*. Until then the change is shown as *proposed*. |

The link type is set per reference (each use of an external task in another plan), not per plan. The same external task can be MONITOR towards one plan and AGREEMENT towards another, and two tasks shared between the same plans can have different types.

**Upgrading MONITOR → AGREEMENT** does not require a new approval round. The upgrade takes effect immediately, and the items' current agreed values carry over as the starting point of the agreement. Only changes made *after* the upgrade go through the AGREEMENT approval workflow. The upgrade is recorded in the AuditLog.

Implementation notes:

- A reference's type comes from its own link; with no link it is MONITOR (`effectiveLinkType`). Plan-level links (one type for every reference between two plans) were removed: stored ones are converted once at startup into links per reference (`LinkService.convertPlanLevelLinks`), so no reference changes type.
- "Carry over" on upgrade copies the owner plan's Agreed-track values into the recipient's Agreed track for referenced items that have no agreed value there yet.
- Using an external item in another plan requires edit rights on the recipient plan and membership of the owner's project — not read access to the owner plan. Choosing AGREEMENT for a reference, or changing its type, needs the manage right on the owner plan **or** the receiving plan (`AccessService.requireLinkManager`): the link binds both sides.
- **Across the project tree**: an external task can be used in plans of any project in the same tree (its parents and subprojects; `assertSameProjectTree`). `ItemService.referenceTargets` lists the plans a user may add it to.
  - A TaskReference, and a link for that one task, are stored with the **recipient plan's project**.
  - An Approval is stored with the **deciding plan's project**, so its members see it in their inbox and their roles are checked there. Look approvals up by `changeRequestId`, track baselines by `planId` (`findTrackBaseline`), and references to a task by `itemId` (`referencesOf`), never scoped to one project.
  - Change events are emitted once per project involved (`perProject`), so every workspace showing an affected plan updates live. A task change reaches every plan using the task **or one of its activities**, since activity dates roll up (`taskChangeAudience`). An external task that is an activity in its owner plan is shown and locked as an activity in plans using it (`ResolvedReference.itemKind`).
- **Reference type**: when a task is added to another plan, MONITOR or AGREEMENT can be chosen. The choice is stored as the reference's link (`setReferenceLinkType`); the default is MONITOR. In the owner's task dialog a MONITOR reference can be upgraded to AGREEMENT and an AGREEMENT reference downgraded to MONITOR; the receiving plan's external-task dialog offers the upgrade too. Extra approving parties can be set through the API (`partyIds`).

### Tracks and agreement state (as implemented)

- **Estimated** is the live plan: the `Task` rows themselves. **Current** and **Agreed** are one `Baseline` each per plan with `kind: "TRACK"`, created with the plan and changed only by accepted ChangeRequests. Named snapshots are `kind: "SNAPSHOT"`, what-if branches `kind: "BRANCH"`.
- `agreementState` (`NONE | PROPOSED | AGREED | REJECTED`) is stored on the `Task` (owner side) and on each `PlanItemReference` (recipient side).
- One `Approval` row is created per required plan (tagged with the plan's `ownerPartyId`) and per extra party on an AGREEMENT link. A user may decide it with one of its `roles` on that plan, or by representing its party.

## 5. Time granularity

Every task is planned in one unit: **hours, days, weeks, months or years**.

- Always store start/end as a **UTC timestamp** + a `granularity` field + `duration` in the chosen unit.
- Display is rounded/snapped to the granularity.
- Working calendar (working days, holidays, working hours) per project; used when calculating hour/day durations.
- **Working days per plan** (`Plan.workingDays`, 0 = Sunday … 6 = Saturday; null = the project's): checkboxes in `PlanDialog`.
  - Everything in a plan is calculated with the plan's calendar (`planCalendar` in `/shared/time`, `calendarOf` on the server; never `project.calendar` directly): schedules, roll-ups, lags and proposals for its tasks. `PlanView.calendar` carries it to the client, where the Gantt and the report's `plan` element shade non-working days (day and hour columns).
  - Changing the days (`PlanService.reschedule`, same transaction) keeps start and duration of hour and day tasks and recalculates their ends; open requests on them are superseded, and tasks used under AGREEMENT get an owner's proposal instead. Baselines do not change.
- Conversion between units happens in a single helper module (`/shared/time`). Do not duplicate date logic.
- Default display time zone: the user's; storage: UTC.

## 6. Baselines, branching and acceptance

### Baseline types

Every plan has at least these three "tracks":

| Track | Meaning |
|---|---|
| **Estimated** | Working draft / forecast. Freely editable by the plan's owners, except the schedule of tasks used under AGREEMENT in other plans (see §4). |
| **Current** | The current internally committed plan. |
| **Agreed** | Agreed with other parties (contract/agreement). |

In addition, users can create **any number of named baselines** (snapshots) over time.

### Branching

- A baseline has a `parentBaselineId` → forms a tree.
- Historical baselines are **immutable** once locked.
- Future "what-if" branches can be created from any baseline and edited independently.
- A branch can be promoted to Estimated/Current through the acceptance workflow.

### BaselineDefinition (settings)

Configures how a baseline type behaves:

```json
{
  "name": "Agreed",
  "acceptFrom": "Current",            // which track items are accepted from
  "requiresApproval": true,
  "approvers": ["PLAN_OWNER"],        // roles/parties
  "externalItemRule": "OWNER_AND_RECIPIENTS", // external: owner + all recipients must approve
  "granularityOfAcceptance": "ITEM",  // ITEM | BATCH | WHOLE_PLAN
  "lockOnAccept": true,
  "allowBranching": true
}
```

Each project starts with three definitions (Estimated, Current, Agreed); see `defaultDefinitions()` in `ProjectService`. The Estimated definition governs promoting a branch to the live plan. `lockOnAccept` means: after each accepted ChangeRequest, a locked SNAPSHOT of the updated track is stored as a child of the track, giving an immutable history.

### Acceptance workflow

1. **Estimated → Current**: per item or in batch. Requires approval according to the definition (typically the plan owner).
2. **Current → Agreed**:
   - Internal items: approval from the plan's approvers.
   - **External items: the owner and all recipients must approve** before the item becomes agreed.
   - Items on AGREEMENT links: all parties to the link must approve.
3. Approval is handled through `ChangeRequest` → `Approval[]`. Status: `PENDING`, `APPROVED`, `REJECTED`, `WITHDRAWN`, `SUPERSEDED`.
4. Acceptance is **atomic**: either the whole ChangeRequest is accepted, or nothing is.
5. A new change to an item with an open ChangeRequest marks the old one as `SUPERSEDED`.
6. **Rejected approval on an external item that is already current in a recipient plan**: the item stays in Current in the recipient plan, but gets the agreement state `REJECTED`. It is not rolled back. The rejected state is shown in the UI and kept until a new ChangeRequest is approved or the item changes.
7. **Proposed task changes** (`PROPOSE_TASK_CHANGE`, see §4): raised in a recipient plan and decided by the owner plan, or raised by the owner plan and decided by the plans using the task under AGREEMENT. Applied to the owner's live task when approved.

## 7. User interface

- **Workspace with any number of panels**: users can open any number of plans, timelines and calendars side by side. The layout is saved as a Workspace.
- **Top bar and icons**: the workspace's top bar has the page tabs on the left, the user on the right and, centred between them (on a row of their own below 1700px), menus (Plans, Timelines, WBS, Activity networks, Products, Organizations; each lists its items and ends with "+ New …") and buttons (Calendar, Approvals, Reports, Project, Members) in `workspace/TopMenu.tsx`. Menus close when an item is chosen, on a click outside and on Esc, so an open menu never covers the panels. Every kind of content has an inline-SVG icon (`components/icons.tsx`, `ContentIcon`) used on the top bar, on Dockview tabs (`IconTab`, written like `DockviewDefaultTab` but naming each close button "Close <title>") and in the structure tree. "+ New plan…" opens `NewPlanDialog` and then the plan's Gantt.
- **Maximize and float**: `GroupActions` (Dockview's `rightHeaderActionsComponent`) is a maximize/restore button on every grid group's tab strip; a double-click on a tab does the same (`toggleMaximized`; floating groups are not maximized). The tabs' right-click menu (`getTabContextMenuItems`, `tabMenuItems`) uses Dockview's built-in items: maximize, float, close, close others, close all. No popout: a separate browser window would lose the shared drag-and-drop context and does not work from `file://`.
- **Metrics** (Project panel, below the structure tree; `views/project/metrics/`): widgets `statistics` (tasks, work packages, products, positions), `wbsSize`, `taskSize`, `productSize` and `resourceSize` (number of work packages / tasks / products / organization positions over time, `SizeChart`, our own SVG step line; the green line shares the main line's days, `seriesOf(…, from)`). A green second line (`part`) counts completed work packages, tasks and products (100%; an activity while all its current subtasks are) and positions held by a member. `MetricsArea` has its own `DndContext`: a widget is dragged by its title onto another and takes its place (arrow keys on the title do the same), can be two columns wide, has a period (graphs) and can be removed and added again ("+ Widget").
  - The layout is `Workspace.viewState.metricWidgets` (per user and project): missing = all widgets, empty = none. Each kind is shown at most once.
  - The numbers come from `MetricsService.projectMetrics` (`GET /api/projects/:id/metrics`, `project.read`), for the project itself without subprojects; external tasks count in the owner's project only. Nothing is stored for the graphs: the history is computed from the items' `createdAt` and the AuditLog (`/server/domain/metrics.ts`), so these entries' `details` must keep:
    - `taskIds` (plan deletion), `isWorkPackage` and `createdAt` (`delete_wbs_element`), `createdAt` (position `delete`), `positionList` (organization `delete`);
    - for the green lines: `progress` on task and product `create`/`update`, `changes.progress` on `update_wbs_element`, `userId` on position `create` and on `update` when the holder changes (`stateIntervals`). A state the log does not explain is dated to the item's `updatedAt`.
  - Work packages deleted before deletions were logged are unknown, and not counted.
- **Members panel** (`views/project/MembersView.tsx`): roles in the project, opened from the top bar, laid out like the Products panel: a row group per member (picture, name, the titles of the positions they hold as badges, from `GET /api/projects/:id/positions` (`OrganizationService.projectPositions`), email and phone), then a line per role (the **Roles** toggle, `aria-pressed`, hides these lines). Role filter chips and a text search. Project administrators get "+ Member" (`MemberDialog`: a role for an existing user), "+ User" (invite, local mode) and Remove. Role pickers default to EDITOR.
- **Project structure** (Project panel): a tree starting at the current project; under each project its plans first, then its subprojects (inactive ones hidden with their subtrees). Under the current project, after its plans: its WBSes and activity networks (with their scope), each with Edit, from `WorkspaceActions` (`wbsProjects`, `activityNetworks`, the same lists as the top bar), then Products and its product views (with their filter; Edit opens `ProductViewDialog`; `productViews`, `editProductView`), then its organizations (Edit opens `OrganizationDialog`; `organizations`, `editOrganization`), then its timelines. Edit opens `WBSProjectDialog` (title and description only; the project number is set on creation and in the WBS panel's form) or `ActivityNetworkDialog` in edit mode (`editActivityNetwork`: name, description, Delete; the scope is fixed after creation). Projects, plans, WBSes and activity networks show their description under the row (`Description`, `.pp-tree-desc`, up to three lines). Subprojects expand on demand and the expanded set is saved in the workspace's `viewState`. A subproject's plans open in the current workspace (its Gantt panel is titled with the subproject's name); the workspace subscribes to live changes of all its subprojects. Timelines belong to a project but can show tasks from any project.
- **Gantt**: hierarchy (WBS) with task IDs, a Progress and a Predecessors column, dependency arrows, drag to move/resize, move up/down among siblings, indent/outdent (→ / ←), a today line, and a timeline scale (hours, days, weeks, months, quarters, years) with zoom −/+, Ctrl + wheel, Fit and Today. The scale logic is library-neutral in `views/gantt/scale.ts`.
- **Baseline overlay**: select one or more baselines and show them as shadow/outline bars behind the active plan. Variances are colour-coded (earlier/later). Default: Agreed, Current, Estimated.
- **Timelines**: user-configurable (name, time span, scale, rows/swimlanes). Tasks are **dragged in** from a plan; the timeline shows references, not copies.
  - Drawn by **ar-timeline-view**. `views/timeline/layout.ts` converts a Timeline to the library's data (one view; each row is one of its timelines, with the same span) and back. The library's model is display state: after each change it reports, the view's rows and entries are saved through the server, then reloaded. Drawing replaces the view's DOM, so it waits for a running drag or save. The library draws at most 1,000 periods, so a longer span is drawn in the next coarser scale (`drawnScale`); the stored scale stays.
  - Rows have an editable name and can be moved up and down. A row has three areas: **callouts above** the timeline, the **timeline** itself (bars in lines) and **callouts below**. Each entry stores its `placement` (`above` | `on` | `below`). Bars have a `line` (no gaps). Callouts have a free position, `calloutX` and `calloutY`, in px from the attachment point on the bar's edge (the middle of a task, a milestone's date).
  - Entries are dragged between lines, areas and rows by the library. Plan tasks are dragged in with dnd-kit: the panel is one drop target, and the library finds the spot under the pointer (`targetAt`, `addEntry`).
  - **Pending requests and proposals**: the timeline reads `pendingItemIds` and `proposedChanges` from the plan views of its tasks. A task with a pending request gets a PEND badge on its bar, milestone or callout. Each `PROPOSE_TASK_CHANGE` is drawn as a dashed outline at the proposed dates, a rectangle or (zero duration) a diamond, through the library's task and callout layers, until the owner decides.
  - Status text is built as DOM nodes, not HTML strings, in the library's templates, because task names are user input.
  - A timeline can show tasks of **any project**; adding a task needs read access to its plan, and the workspace subscribes to live changes of those projects. Deleting a plan removes its tasks from every timeline. Timelines are listed after the plans in the Project panel's structure tree.
  - Entries stored before placement existed read as bars spread over three lines, and callouts stored with a numbered line read at that line's position (`normalizeTimelineEntries`). SQL migrations `0003_timeline_entry_layout` and `0004_timeline_callout_offset` add the columns.
- **Using tasks in other plans**: tasks are dragged from a plan's Task List onto another plan's Gantt or Task List panel. This adds a MONITOR reference in that plan, also for plans of subprojects opened in the workspace. Dropping an internal task asks to make it external first. The task dialog's "Use in another plan" lists the plans using the task with their MON/AGR type, offers the upgrade to AGREEMENT, and adds the task to another plan of the project tree with a chosen type.
- **Calendar view**: day/week/month/year; tasks shown as events, milestones as markers.
- **Status indicators**: internal/external, MONITOR/AGREEMENT, pending approval, rejected, variance against agreed. Plans show MON/AGR on references, and owner plans on their external tasks: one badge per type in use, its tooltip listing the plans.
- **Proposed task changes** (`PROPOSE_TASK_CHANGE`) are drawn in the Gantt as a dashed outline at the proposed dates, in the proposing plan and the owner plan (`PlanView.proposedChanges`), until the owner decides.
- **Task audit log**: the task dialogs (own and external tasks) have an "Audit log" tab: the task's changes, the requests covering it with their approvals and comments, and its uses, link types and dependencies, newest first (`AuditService.taskHistory`, `GET /api/items/:id/history`; only projects the user can read).
- **Approval inbox**: list of ChangeRequests the user needs to act on, in the workspace's project and its subprojects. The task dialogs (own and external tasks) also list the open requests covering that task (`ChangeRequestService.pendingForItem`), with Approve/Reject where the user may decide. Both use the same decision endpoint (UI only).
- Live updates via WebSocket when other users change data.

### Gantt library: DHTMLX Gantt Community Edition (MIT)

- Package: `dhtmlx-gantt` v10+ (MIT, shipped as TypeScript/JS source). Do **not** use PRO-only APIs; `dhtmlxgantt.d.ts` also lists PRO methods that do not exist in this edition.
- Framework-agnostic; wrap it in our own component. PRO framework wrappers are not available.
- Features **not** in the Community Edition that this system needs, and which we build ourselves:
  - **Baseline overlay** (multiple baselines per bar) — rendered as our own layer positioned with the Gantt's date-to-pixel API and kept in sync on scroll/zoom.
  - **Working-time calendars** — calculated in `/shared/time` and on the server, not by the Gantt. The adapter only shades non-working days (`setWorkingDays`, `timeline_cell_class`).
  - **Today line** — implemented in the overlay layer with `posFromDate()`; the chart's date range always includes today.
  - **Markers**, **undo/redo**, **multi-select and horizontal drag** — implement in our own UI layer if needed.
- Auto-scheduling, critical path and resources are out of scope for the Gantt component; any scheduling logic lives in `/server/services`.
- Keep all DHTMLX-specific code behind an adapter in `/client/views/gantt` so the library can be replaced (or upgraded to PRO) without touching the rest of the client.
- **Panel resizes**: Dockview resizes panels and moves them between groups without a window resize. DHTMLX's own size watcher (a hidden iframe) stops working once the panel is moved, so the adapter re-renders from a `ResizeObserver` on its container; the calendar view does the same with FullCalendar's `updateSize()`. Any other view that measures its container needs the same (ar-timeline-view does this itself). Guard against re-layout loops: ignore size changes under 1px (fractional display scaling), never derive a size from a `scrollHeight` the element itself contributes to, and keep the workspace page from scrolling (`body:has(.pp-workspace)`), since a page scrollbar's width shifts every panel.
- Do not modify the library source in place. If a patch is unavoidable, keep it in `/client/vendor-patches` with a note explaining why.

## 8. Reports

- A report is a **ReportDefinition**: a name and an ordered list of `elements` (`/shared/src/report.types.ts`), each with an id, an optional heading and its own settings. It can be rerun at any time, through the API also as of a baseline (`asOfBaselineId`).

| Element | Shows |
|---|---|
| `heading` | The user's own heading (`title`) on level 1–3. Headings of other elements are on level 2. |
| `text` | Plain text; line breaks are kept. |
| `picture` | An uploaded picture (a JPEG data URL on the element), with width, position and a caption below it. |
| `index` | The report's headings down to a level, with page numbers (PDF) and links. |
| `pageBreak` | PDF: a new page, with page size and orientation (null = as before). |
| `headerFooter` | PDF: left, center and right area of the page header and footer, with variables; also page size and orientation (`PageSetup`, as `pageBreak`). |
| `noFrontPage` | PDF: page numbers start at 2. |
| `metric` | One of the Project panel's metric widgets (§7), graphs with a period and, where the widget has it, the green line with a legend (`sizeDrawing`'s `part`). |
| `plan` | A plan drawn like its Gantt panel (`ganttDrawing`): columns (with progress), calendar, bars, dependencies, proposals, today line, baselines as thin bars; optional period. No status badges. |
| `wbsGraph` | A WBS as a figure (`wbsFigure.ts`), arranged like the WBS panel's `wbs` preset (top level in a row, the rest in indented columns), with further rows when it is wider than the page. Optional dependencies (off by default) and caption. |
| `workPackages` | The project's work packages in the order and with the codes of a WBS, each as a `record` block (`ReportService.workPackages`): code, title, progress; description; resources; incoming and outgoing dependencies; connected tasks (hidden ones counted); input and output products. Not a list: no CSV. |
| `wbsList` | A WBS as an indented table. Stored as `wbs` before there was a graph (`normalizeReport`). |
| `timeline` | A timeline: rows, bars and callouts (callouts are placed automatically, not at their own offsets). |
| `orgChart` | An organization as a figure (`orgFigure.ts`, our own layout like the panel's `org` preset): round pictures (JPEG) or initials, titles, holders, department looks (`departmentLook`), 2nd lines dashed and 3rd dotted, a legend; caption. |
| `orgList` | An organization's positions in hierarchy order (indented; assistants marked) with holder, department, reports to, 2nd and 3rd reporting (columns named by `lineLabelOf`), email and phone. A list (CSV). |
| `activityNetwork` | An activity network as a figure (`network.ts`): our own layout in columns by dependency, elements without dependencies below. Not the panel's layout, which is the library's in the browser. |
| `taskList` | A table of tasks of one plan, or of all the user can read: period, kinds, name filter, and with one plan the variance against baselines. |
| `productList` | A table of products, all or those of a product view, with or without a row per configuration identifier. |
| `memberList` | A table of the project's members: a line per role, with plan, email and phone. Plans the reader cannot read are shown as "Another plan". |

- **Formats**: HTML (the preview) and PDF for every report. **CSV only for lists** (`isListElement`): one list of a report (`RunReportInput.elementId`), or a report whose only content is a list (`csvElementOf`; `index`, `pageBreak`, `headerFooter` and `noFrontPage` do not count). The server enforces this; the client uses the same functions to show the buttons.
- **Rendering** (`/server/services/reports`): `ReportService` turns the elements into a `ReportDocument` (parts, one per page break, with sections of notes, numbers, tables, records, figures, text and pictures; a `record` is a table about one thing: rows of labelled fields that share the row's width, kept on one PDF page when it fits), which `html.ts` and `pdf.ts` render. A figure is a `Drawing` of simple shapes (`figures.ts`; also round-clipped JPEG `image`s and `dotted` lines), drawn once and output as SVG and as PDF vector graphics, so both look the same. A new kind of element needs its type and schema, a case in `ReportService.section`, `reportElementTitle`, and its entry in the client's `elements.ts`.
- **Pages** (PDF; the HTML preview only marks them):
  - Each `Part` has its page format and starts on a new page. The first page break, with no content before it, sets up the first page instead (default `A4 landscape`). Two in a row give an empty page.
  - A `headerFooter` counts for its whole part and the following ones, until another one; its page format also counts for its whole part, so `buildDocument` settles all formats before it makes the sections. The preview shows the header where it starts and the footer after the last part it counts for (`areaLine`; empty ones are left out). Without any, the footer has the report's name and the page number.
  - `pdf.ts` lays the report out twice: the second time the index has its page numbers. So nothing in the layout may depend on them.
  - Graphs (`Drawing.shrink`: WBS, activity network) are scaled down, to 70% at most, to stay on one page with their heading; other figures, and larger graphs, are split at their `breaks` (`figureSize` in `pdf.ts`).
  - Figures are drawn as wide as the page (`figureWidth`), and scaled down on pages narrower than 480 pt.
- **Variables** (`REPORT_VARIABLES`, `fillVariables`): `$page`, `$pages`, `$date` (also `$data`), `$report`, `$project`, `$baseline` (the one the report is run as of, else those its elements compare with), `$user`; all but the page numbers also in the user's headings, texts and captions. `$span` joins an area with the next one (`joinCells`). Unknown names stay as they are. The text is filled in once, so a project's name cannot contain a variable.
- **Pictures**: the client converts the file to JPEG, at most 1600 px and 700,000 characters (`reportPicture.ts`), because a JPEG goes into the PDF as it is (`readJpeg` reads its size). All pictures of a report together are limited by the size of a request (`express.json`). MCP gets reports without the picture data (`withoutPictures`).
- **Deterministic**: same definition + same data = same result. Only the metric graphs, which end today, the today line in plans, and `$date` and `$user` also depend on when and by whom it is run (`now` is a parameter of `run`).
- **Access**: `project.read` to see, run and edit reports. Elements show only content of the report's own project and plans the user can read; otherwise the report says so.
- **Deleted content**: deleting a plan, WBS, timeline, activity network, product view or organization removes its elements from the project's reports in the same transaction (`removeFromReports`).
- **Older definitions** (plans, timelines, baselines and filter, without `elements`) are read as a task list per plan and a timeline element each (`normalizeReport`), and stored in the new form when saved.

### UI

- **Reports panel** (`views/reports/ReportsView.tsx`): the list of reports (Edit, Preview, PDF, CSV where possible, Delete). "+ Report" asks for a name only and then opens edit mode.
- **Edit mode** (`ReportEditor.tsx`): the available elements on the left (`elementChoices` in `elements.ts`), the report on the right. There is one element per kind of content; the plan, WBS, timeline or activity network it shows is chosen in its settings (null until then; the only one there is, is chosen at once). Product views are still listed one by one. The settings of elements the user fills in are open when they are added (`needsInput`). Elements are dragged in, or added last with a click, and moved by dragging their title or with the arrow keys. It has its own `DndContext`; the report is one drop target and the place follows from the pointer (`insertIndex`). Settings per element are in `ElementSettings.tsx`. Every change is saved at once, in order (`useReportDraft`); after a failed save the stored report is shown again. An open preview follows the changes.

## 9. Storage

### StorageAdapter (contract)

Both adapters implement the same interface. Write tests against the interface and run them for both.

```ts
interface StorageAdapter {
  // CRUD for all entities
  get<T>(type: EntityType, id: string): Promise<T | null>;
  query<T>(type: EntityType, filter: Filter): Promise<T[]>;
  save<T extends Versioned>(type: EntityType, entity: T): Promise<T>; // optimistic locking
  delete(type: EntityType, id: string, version: number): Promise<void>;
  // Transaction for atomic acceptance
  transaction<R>(fn: (tx: StorageAdapter) => Promise<R>): Promise<R>;
}
```

- All entities have `id` (UUID), `version` (integer), `createdAt/By`, `updatedAt/By`.
- **Optimistic locking**: `save` fails with `ConflictError` if `version` does not match. `version: 0` means create; the stored version is then 1.
- `query` accepts equality filters only on the fields listed in `QUERYABLE_FIELDS` (both adapters enforce the same list). Results are ordered by id.
- Inside `transaction(fn)`, use only the `tx` adapter passed to `fn`. SQLite has a single connection, so calling the outer adapter inside a transaction deadlocks.
- The audit log is append-only at the storage level: updating or deleting entries fails. Entry ids are time-ordered (UUIDv7 with a counter, `timeOrderedId`), so entries written in the same millisecond keep their order.

### FileAdapter

```
data/
  .lock                             (held while a transaction commits)
  users/<userId>.json, parties/<partyId>.json, oauth-clients/<clientId>.json
  audit/<yyyy-mm>.jsonl             (entries without a project)
  projects/<projectId>/
    project.json
    plans/<planId>.json
    items/<itemId>.json
    references/<referenceId>.json
    baselines/<baselineId>.json     (tracks, snapshots, branches; locked ones are never modified)
    baselineDefinitions/<id>.json
    links.json, dependencies.json, roles.json
    changeRequests/<id>.json, approvals/<id>.json
    timelines/, reports/, workspaces/
    wbs/                            (see §14)
    products/items/<productId>.json, products/views/<viewId>.json, products/links.json
    organizations/charts/<organizationId>.json, organizations/positions.json, organizations/departments.json
    audit/<yyyy-mm>.jsonl           (append-only)
```

- Write atomically: every write goes through a transaction that buffers changes, writes all temp files, then renames them into place.
- One lock for the whole data directory (an in-process mutex plus an exclusive `.lock` file for other processes), instead of one lock per project: a transaction does not know in advance which projects it will touch.
- Suitable for small teams / simple installations.

### SqlAdapter

- Migrations versioned in `/server/storage/sql/migrations`. Never modify a migration that has been run.
- Core tables: `project, plan, plan_item, plan_item_reference, plan_link, dependency, baseline, baseline_item, baseline_definition, change_request, approval, timeline, timeline_entry, workspace, report_definition, app_user, party, oauth_client, role_assignment, audit_log`, plus the WBS tables (§14), `product, product_link, product_view` (migration `0008_product`; §15) and `organization, org_position, department` (migration `0010_organization`; §17).
- `baseline_item` stores a snapshot of dates/duration per item per baseline.
- Table layout (`storage/sql/tables.ts`): every entity table has `id`, `version`, `created_at`, `updated_at`, a `data` column holding the entity as JSON, and real indexed columns for each queryable field. `baseline_item` and `timeline_entry` are fully relational child tables. Adding a field that is not queryable (e.g. the project's `parentProjectId`, `projectType`, `active`) needs no migration: it lives in `data`.
- Migrations are registered statically in `migrations/index.ts` (no file scanning) and import from `kysely/migration`. The server runs pending migrations at startup; `npm run migrate` does the same on demand.
- SQL Server connection strings use the URL form `mssql://user:pass@host:1433/db?encrypt=true&trustServerCertificate=false`.
- **MariaDB** (`dialect: "mariadb"`, 10.6+) runs on Kysely's MySQL dialect with the `mysql2` driver. Connection strings use `mariadb://user:pass@host:3306/db` (`mysql://` accepted; `?ssl=true[&sslRejectUnauthorized=false]` for TLS; `parseMariadbUrl`). Every MariaDB table is created with `engine=InnoDB default charset=utf8mb4 collate=utf8mb4_nopad_bin` (`modifyEnd`), so comparisons are exact as in the other backends; JSON goes in `longtext`, floats in `double`. A new migration that creates a table must add the same options for MariaDB. The MariaDB branches in `0001` and `0002` were added after those migrations had run elsewhere; they change nothing for the other dialects.
- Use parameterised queries; no string concatenation of SQL.

## 10. Access control and multi-user

- Roles per project/plan: `ADMIN`, `PLAN_OWNER`, `EDITOR`, `APPROVER`, `VIEWER`.
- Parties represent organisations/teams in approvals; a user can represent a party.
- All access control is enforced in the server.
- All changes and approvals are written to the AuditLog. This includes invitations, sign-ups, set-password links sent and used, and changes to users.
- System administrators manage all users. Project administrators invite and assign users in their own projects only (see "Local accounts, invitations and email" in §2).

## 11. Conventions for Claude

- Business rules (acceptance, approval, link types) belong in `/server/domain` and `/server/services`, with unit tests. No rules in adapters or the UI.
- When changing the data model: update shared types, both adapters, the SQL migration and this file.
- Every new feature that touches storage must be tested against **both** backends.
- Dates/times: use only the helper module in `/shared/time`.
- Locked baselines must never be modifiable — add a test if you touch baseline code.
- All project language is English: UI text, code, identifiers, comments and documentation.
- Do not introduce new dependencies without justifying them in the PR description.
- **Always record changes in `CHANGELOG.md`**: a short summary of each user-visible change (features, changes, fixes, dependency updates) under `## Unreleased` at the top of the version list, in `### Added`, `### Changed`, `### Fixed` or `### Removed`. Create the heading if it doesn't exist. One line per change, written for users and administrators, not a list of files.

## 12. Tooling and commands

### Tools

| Area | Tool |
|---|---|
| Monorepo | npm workspaces: `client`, `server`, `shared` |
| Client build/dev | Vite (React + TypeScript) + `vite-plugin-singlefile` (one `index.html` that runs hosted or from `file://`); dev server proxies `/api` and WebSocket to the server |
| Server dev | tsx (watch mode) |
| Server build | tsc |
| SQL / migrations | Kysely (PostgreSQL, SQLite, SQL Server, MariaDB via mysql2) |
| Unit/integration tests | Vitest (client, server, shared) |
| Backend tests | Testcontainers for PostgreSQL, SQL Server and MariaDB; SQLite and FileAdapter in-process |
| End-to-end tests | Playwright |
| Lint/format | ESLint (typescript-eslint, react-hooks) + Prettier |
| Type check | `tsc --noEmit` across all packages (Vite and tsx do not type-check) |

- The `StorageAdapter` contract test suite is parameterised and runs against every backend: file, SQLite, PostgreSQL, SQL Server, MariaDB. Service and MCP tests run against file and SQLite (`server/src/testing/backends.ts`).
- Testcontainers requires Docker. Backend tests that need Docker can be skipped locally with `SKIP_CONTAINER_TESTS=1`, but always run in CI.
- TypeScript is pinned to 6.0: TypeScript 7 (native) is not yet supported by typescript-eslint.
- `@planning/shared` is consumed from source during development through the `source` export condition (tsx `--conditions=source`, Vite/Vitest `resolve.conditions`, `customConditions` in tsconfig). The server production build uses `shared/dist`, so `npm run build` builds shared first.
- `npm run dev` uses `config.dev.json` (file backend in `./data`, local auth) via `server/.env.development`.
- The config file may contain `//` comments.

### Commands

```
npm install                 # install all workspaces
npm run dev                 # server (tsx watch) + client (Vite) together
npm run build               # build shared, server and client
npm start                   # run the built server (config.json in the working directory; loads .env if present)
npm run typecheck           # tsc --noEmit for all packages
npm run lint                # ESLint
npm run format              # Prettier (write)
npm test                    # Vitest, all packages, all backends
npm run test:e2e            # Playwright
npm run docs:images         # regenerate docs/images/tutorial (also run by build; skipped without Chromium or with SKIP_DOCS_IMAGES=1)
npm run migrate             # run Kysely migrations against the configured SQL database
npm run migrate:make <name> # create a new migration
.\scripts\deploy.ps1        # build and upload over SSH (password); reads deploy.server.json + deploy.password (gitignored)
npm version <version>       # release: checks CHANGELOG.md has an Unreleased section, sets the version in all packages,
                            # renames "## Unreleased" to "## <version>", commits, tags v<version> and pushes (scripts/update-version.mjs)
```

Before considering a change done: `npm run typecheck`, `npm run lint` and `npm test` must pass.

**Versions**: all packages (root, `shared`, `server`, `client`) have the same version, set only by `npm version` (major/minor/patch or an exact version) on a clean working tree. The `preversion` script refuses a release without changes under `## Unreleased`; `version` (`scripts/update-version.mjs`) syncs the workspaces and `package-lock.json` and renames the section `## <version>` (no date), as in ar-graph-view and ar-timeline-view; `postversion` pushes with the tag. The client shows its version in the sign-in page's lower right corner: Vite reads `client/package.json` at build time (`define: __APP_VERSION__` in `vite.config.ts`, `APP_VERSION` in `client/src/version.ts`; "dev" where it is not set), so a release needs no other edit.

## 13. Open decisions

## 14. Work Breakdown Structure (WBS)

A project can define **Work Breakdown Structures** to organize work hierarchically from a WBS Project (root) through summary elements to work packages. The WBS is **independent of Plans**: a project may use one, both, or neither.

**Several WBSes, one set of work packages.** A project may have several WBSes, each a different hierarchy over the same work (e.g. organisation-oriented, product-oriented). **Work packages are shared**: every work package of the project is in every WBS and every activity network. **Summary elements belong to one WBS.** Each WBS places each element in its own way (`WBSPlacement`: parent, code, sort order); a work package without a placement in a WBS is shown standalone at its top level.

### Core Entities

| Entity | Description |
|---|---|
| **WBSProject** | Root level of a WBS in a project. Has a name, description, project number (top-level index) and `isMaster`: exactly one WBS of a project is the **master WBS** (see Codes). |
| **WBSElement** | The content of an element: `projectId`, title, description and an **explicit** kind `isWorkPackage` (set on creation, never derived from children). A work package has `wbsProjectId: null` (it is in every WBS); a summary element has its WBS's id. |
| **WBSPlacement** | Where one element sits in one WBS: `wbsProjectId`, `elementId`, `parentId` (a summary element of that WBS, null = top level) and `sortOrder` (gaps are fine). No code: codes are computed. Older data may still have a `code`, which only orders siblings with the same `sortOrder`. At most one per (WBS, element). |
| **WBSNode** (API view, not stored) | An element merged with its placement in one WBS (`buildNodes` in `/server/domain/wbsTree.ts`). `placementVersion` is the placement's version, 0 for a synthesized standalone placement of an unplaced work package (last at the top level, in creation order). `sortOrder` is the place among the siblings (1, 2, 3…), `calculatedWBSCode` the code there ("1.2.3"), `masterWBSCode` a work package's code in the master WBS (null in the master itself and for summary elements). |
| **WBSDependency** | Dependency between two elements (`fromElementId` = predecessor, `toElementId` = successor): FS, SS, FF, SF with an optional lag (`lagValue`, `lagUnit`; negative = lead). Between two work packages it is **project-wide** (`wbsProjectId: null`, shown in every WBS); with a summary element it belongs to that element's WBS. |
| **ActivityNetwork** | Named view of the project's work packages, with the codes of one WBSProject (or of every WBS in the project) and the dependencies as edges; summary elements that take part in a dependency are shown too. Visualized in ar-graph-view. UI-only; not versioned through baselines. |

### Codes and the master WBS

- **Codes follow from the hierarchy** and are never stored or entered: `buildNodes` numbers the siblings 1, 2, 3… from the top down whenever a WBS is read. So every add, move or delete recodes the elements after and below it.
- **Master WBS** (`WBSProject.isMaster`): the first WBS created in a project, until another is chosen with the "Master WBS" checkbox in `WBSProjectForm` (`updateWBSProject` clears the old one in the same transaction; the master itself cannot be unchecked). Deleting the master makes the first created of the others the master. Projects from before are converted at startup (`chooseMasters`).
- **Referring to a work package outside a WBS uses its master code**: the task dialog's list (`WorkPackage.wbsCode`), product uses (`ProductUseTarget.codes`, master first), project-wide activity networks. Use `masterFirst` to order WBSes for this. Summary elements are only in their own WBS and have the code there.
- **In a WBS that is not the master**, its activity networks and its report elements, a work package shows both: `2.1 (1.3)` (`wbsCodeText` in `/shared/domain/wbsCode.ts`; use it wherever a `WBSNode`'s code is shown).

### Elements and placements (`WBSService`)

- `createElement(wbsProjectId, input)` places the element in that WBS; a work package also appears in every other WBS (standalone, top level). Creating a WBS gives every existing work package a standalone placement numbered 1..n.
- `updateElement(id, input)`: title, description and a work package's `progress` (percent done; refused for summary elements; `setElementProgress`) are checked against the element's `version`; `parentId` and `sortOrder` (the place among its siblings, 1 = first; default: last under a new parent) change the placement in `input.wbsProjectId` (default: the summary's own WBS, else the project's master WBS), checked against `placementVersion`. The server renumbers the siblings (`saveOrder`), so a move is one request.
- **Progress**: `WBSElement.progress` on work packages (missing = 0). `WBSNode.progress` rolls it up in `buildNodes`: a summary element's is the mean of the work packages below it in that WBS (null without any), a WBS's the mean of all the project's work packages (`wbsProgress`), the same in every WBS. Nodes show it in their upper right corner; the forms use `ProgressField`.
- **Delete**: a work package is removed everywhere (placements, task links, dependencies). A summary element is removed with the summary elements below it; work packages below it are lifted to standalone top level in its WBS. Deleting a WBS removes its summaries, placements, own dependencies and networks; work packages stay.
- There is no change of kind.
- Elements stored before placements existed (with `parentId`/`code` on the element) are converted at startup (`WBSService.convertToPlacements`): leaves become shared work packages (ordered by their old code, standalone in the other WBSes), the rest summary elements of their WBS; work-package-to-work-package dependencies become project-wide.

### WBS and Plans Integration

- A **Task** can optionally link to a WBS Work Package via `wbsWorkPackageId` on the Task.
- Multiple Tasks (across different Plans and projects) can link to the same Work Package.
- A Task cannot link to a summary element (only Work Packages). The task dialog lists the project's work packages (`GET /api/projects/:projectId/work-packages`).
- Unlinking is always allowed; deleting a work package removes its Task links.
- A work package's form (WBS and activity network panels) lists its **connected tasks** from every plan (`WorkPackageTasksSection`, `WBSService.tasksOfWorkPackage`); those in plans the user cannot read are only counted. Task events also go to the project of the task's work package (`eventFor`), so the list is live across projects.
- **+ Task** beside Connected tasks (`WorkPackageTaskDialog`, for project editors) opens `ItemDialog` for a new task with a plan picker (`planPicker`; the project's plans, the last chosen one remembered in `Workspace.viewState.taskPlanId`, `WorkspaceActions.taskPlanId`) and `defaults`: the work package's title, `wbsWorkPackageId`, and predecessors suggested from its incoming dependencies on other work packages (`suggestedPredecessors` in `views/wbs/taskFromWorkPackage.ts`: their tasks' local IDs in the chosen plan with the dependency's type and lag; tasks not shown in that plan are named in a hint).
- **Create tasks…** on the WBS project's form, and on a summary element's (also in their node menus; the element form's action buttons sit right below Save/Reset) (`summaryElementId`: only the work packages below it, `workPackagesUnder` in `wbsGraph.ts` for the dialog's counts; predecessors may be outside it) (`WorkPackageTasksDialog`, for project editors; same plan picker and remembered plan), creates a task for every work package of the WBS in one transaction (`ItemService.createForWorkPackages`, `POST /api/wbs-projects/:id/tasks`, `createWorkPackageTasksInput`): at the plan's top level in the WBS's order, named after the work package and linked to it, with the chosen start, duration and unit. `skipLinked` (default on) leaves out work packages with tasks in any plan. `linkDependencies` (default on) turns each dependency between two work packages (not those with summary elements) into a plan dependency from the predecessor's tasks shown in the plan (existing and new) to the new task, and schedules the new tasks in dependency order (`dependencyOrder`) as early as those allow, never before the start (`earliestSchedule` in `/server/domain/dependencies.ts`). Existing tasks are not changed. One live event per project, not one per task.

### WBS Hierarchy Rules

- **Parents** (`assertParent`): only summary elements of the same WBS have sub-elements; never under itself or a descendant; at most `MAX_WBS_DEPTH` (20) levels.
- **Indent/outdent**: indent only under the summary element above; outdent one level up, right after the old parent. Reorder (up/down) moves one place among siblings.

### WBS Dependency Rules (`/server/domain/wbsDependencies.ts`)

- Both elements are shown in the WBS (work packages always are) and differ; work packages and summary elements can both be linked. Loop checks run over all dependencies of the project that apply in that WBS.
- An element cannot depend on its own summary elements or sub-elements, and a move that would put two linked elements in one branch is refused (`assertMoveKeepsDependencies`).
- The same predecessor → successor pair is stored once; dependencies may not form a loop.
- `WBSService.linkElements` chains elements in the given order with Finish-to-Start (each to the next) in one transaction, skipping pairs already linked; one refused pair saves nothing.
- Links stored per activity network before dependencies belonged to the WBS (entity `activityNetworkLink`) are converted at startup (`WBSService.convertNetworkLinks`; links that break the rules are dropped).

### UI: WBS Panel and Activity Networks

- **WBS menu** (workspace top bar): lists the project's WBS projects (opens one in a WBS panel) and "+ New WBS…", which opens the WBS dialog (title (stored as `name`), project number — next free one suggested — and description) and opens the new WBS. The list is owned by the workspace and shared through `WorkspaceActions` (`wbsProjects`, `editWBS`), so the top bar, the Project panel's tree (WBS rows with Edit) and WBS panels stay in step. WBS and Activity Network changes emit live-update events (`wbsProject`, `wbsElement`, `wbsDependency`, `activityNetwork`): open WBS panels reload their elements and dependencies, and Activity Network panels likewise, so a change in a WBS appears at once in networks showing it.
- **WBS panel** (Dockview, one per WBS project; `views/wbs/WBSView.tsx`): the WBS drawn by **ar-graph-view** (`ar-graph-view/react`, `wbs` layout preset), the WBS project on top, summary elements and work packages styled apart, and the dependencies as the link layer `dependencies` (dashed; shown in hierarchy layouts). `views/wbs/wbsGraph.ts` converts the elements and dependencies to graph data and holds the tree rules (sibling order, and the new `Placement` (parent and place) of a move, indent, outdent or drop). The graph is display state: the library's editing menu is off, every change goes through the REST API and the data are reloaded. `views/wbs/graphPanel.tsx` holds what both graph panels share: `useGraphSelection` (selection in click order, kept with the viewport across redraws: noted in a layout effect before the wrapper parses new data), `NodeMenu`/`nodeMenuAt` and the graph settings.
  - Summary elements and work packages are drawn the same size (named node style `ELEMENT_STYLE`). A work package shows usage icons for input products, output products and connected tasks in its lower right label (`labels.bottom_right`, `USAGE_ROW` in `wbsGraph.ts`), dimmed when there are none, from `WBSService.workPackageUsage` (`GET /api/projects/:projectId/work-package-usage`, counts per work package; tasks also in plans the user cannot read), reloaded on task, plan, product and product link events.
  - Each node shows its full code in the upper left corner (`labels.top_left`) and a ⋯ button in its body template (`NODE_MENU_TEMPLATE`; a button is a control to the library, so it neither drags nor selects). It, or a right-click, opens the panel's own node menu, handled in the capture phase before the library sees the click. **All structure changes are made there**: Add work package / Add summary element (as children; summary elements only), Add sibling, Move up/down, Indent (disabled unless the sibling above is a summary), Outdent, Link to…, Delete (the same two Add items on the WBS node); Create tasks… on summary elements and the WBS node. A new element is selected and its title focused with the text selected.
  - **Drag and drop** builds the hierarchy: the view has `reparent: true`, so the library marks a node held over another for 400 ms and, on drop, moves the dragged node in its own model and fires `node_reparented`. The panel saves the new place with `dropOn` (`wbsGraph.ts`): onto a summary element or the WBS node → last child; onto a work package → right after it under the same parent (so dragging also reorders). The reload redraws from the server, also when the server refuses the move (e.g. dependencies). A drop elsewhere only offsets the node (display state).
  - Toolbar: + Work package, + Summary; **Reset layout** (`ResetLayoutButton` in `graphPanel.tsx`, also in the Activity Network panel: the library's `resetLayout()` clears dragged offsets/positions, then `fit()`); **Link** (the selected elements, Ctrl+click for several, are chained Finish-to-Start in selection order; with one selected, the library's `startLink` waits for a click on the successor, and its `edge_added` event is saved as an FS dependency); **Dependencies** (`aria-pressed` toggle: `setLayerVisible`, no redraw).
  - Selecting an element shows `WBSElementForm` beside the graph (below it when the panel is narrower than 40rem, a container query): its code (read-only), title, description, and its incoming and outgoing dependencies (type, lag, unit saved on change; × removes; the other element's name selects it), plus "Link to…", and for summary elements "+ Work package" / "+ Summary" (add a sub-element; `onAddChild`, not passed by the Activity Network panel), and move buttons ↑ ↓ ← → (`moves: ElementMoves`; up/down among siblings, ← outdent, → indent; built by `movesOf` in `WBSView`, which the node menu uses too; not shown in activity networks). Other structure changes are in the node menu. Selecting the WBS project itself shows `WBSProjectForm` in the same place: name, project number, description and the "Master WBS" checkbox (Save/Reset), "+ Work package" / "+ Summary" at the top level and "Delete WBS…"; it reports through `WorkspaceActions.wbsChanged` (refresh the list, retitle or close the panel). The WBS dialog is used for creating a WBS and from the Project panel's Edit. Saves send `wbsProjectId` and `placementVersion` with the element's `version`.
  - Clicking a dependency's arrow or label selects it (Ctrl+click adds; the edge id is the dependency id). `WBSDependencyForm` then shows its predecessor, successor, type and lag, and Delete; the Delete key in the graph deletes the selected dependencies (`onDeleteKey`; the library ignores keys with its menu off). Edge selection is kept across redraws like node selection.
  - Tasks dragged from a plan onto a work package are linked to it (`dropOnWBS`; the panel is one dnd-kit drop target and the graph's `targetAt` finds the node, as for timelines). `PUT /api/items/:id/wbs-link`.
- **Activity Network panel** (own tab; top bar: Activity networks → list, "+ New activity network…" with name, scope and description): the project's work packages (with the codes of its WBS; a project-wide network loads every WBS and keeps each node and dependency once, with the master WBS's code), plus linked summary elements, as nodes and the dependencies as edges (`networkGraphData`, `activity_network` layout, labels such as `FS+2d`). The same Link button, node menu (Link to…), dependency selection and forms as the WBS panel; a dependency with a summary element is saved in that element's WBS.

### Business Rules

- **Access** (`WBSService`, `ActivityNetworkService`; the context comes first in every method): reading needs `project.read`. WBSes, elements, dependencies and activity networks are changed by editors of the project's plans, project-wide or of a single plan (`AccessService.requireProjectEditor`, as for products).
- Linking a Task to a Work Package requires `plan.edit` on the Task's Plan and read access to the work package's project. Every way of linking (`linkTaskToWorkPackage`, and `wbsWorkPackageId` on create and update) goes through `ItemService.requireWorkPackage`.
- Activity Network changes are **not versioned** through baselines and do not create approval workflows. Changes to Activity Networks are purely UI-state.
- WBS dependencies follow the rules above (no loops). No auto-scheduling.
- **Read-only users**: `ProjectSummary.canEditContent` (`AccessService.isProjectEditor`) says whether the user may change the project's WBSes, activity networks, products and product views. The client reads it from `useProject()` and leaves out the edit buttons, the node menu and dragging in the hierarchy; forms then only show the data. The server checks every change anyway.

### Design rationale

- **Independent of Plans**: projects are organised by deliverables (WBS), by phased delivery (Plans), or both. So the WBS is not part of baselines, ChangeRequests or approvals; WBS changes are live.
- **Activity networks are planning views**: dependencies between elements state intended order; they are not versioned and need no approval. The server checks their structure (no loops, see the dependency rules), but nothing is scheduled from them (§13).
- **Codes computed, not stored**: they follow from the placements, so they cannot get out of step with the hierarchy. A WBS is always read as a whole, so this costs nothing extra.
- **One work package per task**: a task has a single `wbsWorkPackageId`; many tasks (in any plan) may share a work package. A many-to-many link would need its own entity.

### Not built yet

From the original design, still open:

- The number of linked tasks per work package on the nodes of the WBS graph (the element form lists the tasks).
- `ActivityNetwork.viewState` (zoom, pan) exists in the schema and API but the client does not save or restore it.

### Storage

**FileAdapter**: New folders under `projects/<projectId>/wbs/`:
- `projects/<wbsProjectId>.json`
- `elements/<wbsElementId>.json`
- `placements.json` (WBS placements)
- `networks/<networkId>.json`
- `dependencies.json` (WBS dependencies)
- `networkLinks.json` (legacy per-network links; emptied by the startup conversion)

**SqlAdapter**: New tables:
- `wbs_project`: WBSProject entities; queryable by `projectId`, `sortOrder`
- `wbs_element`: WBSElement entities; queryable by `projectId` (column added by migration `0007_wbs_placement`), `wbsProjectId`, `parentId`, `isWorkPackage`, `sortOrder`
- `wbs_placement` (migration `0007_wbs_placement`): WBSPlacement; queryable by `projectId`, `wbsProjectId`, `elementId`, `parentId`
- `activity_network`: ActivityNetwork entities; queryable by `projectId`, `wbsProjectId`
- `activity_network_link`: legacy per-network links (converted at startup); queryable by `activityNetworkId`, `fromWorkPackageId`, `toWorkPackageId`
- `wbs_dependency` (migration `0006_wbs_dependency`): WBSDependency; queryable by `projectId`, `wbsProjectId`, `fromElementId`, `toElementId`

New column on `plan_item`:
- `wbs_work_package_id` (nullable, the work package's id; added by `0005_wbs`, filled since `0009_task_work_package`): `Task.wbsWorkPackageId` is queryable

### Audit Log

All changes are written in the transaction of the change:

- `WBSService`: `create_wbs_project`, `update_wbs_project`, `delete_wbs_project`; `create_wbs_element`, `update_wbs_element` (content and moves, `details.changes`), `delete_wbs_element`; `create_wbs_dependency`, `update_wbs_dependency`, `delete_wbs_dependency` (with both elements' titles). Deletions log the counts of what went with them (`WBSDeleteCascadeInfo`); dependencies removed that way have no entry of their own. The metrics use the create and delete entries of elements (see §7).
- `ActivityNetworkService`: `create_activity_network`, `update_activity_network` (not for `viewState` alone), `delete_activity_network`.
- `ItemService`: `link_task_to_work_package`, `unlink_task_from_work_package`.

### MCP Support

Tools:
- `list_wbs_projects`, `get_wbs_project`, `create_wbs_project`, `update_wbs_project` (also `isMaster`), `delete_wbs_project`
- Get WBS tree (with Work Packages leaf-only view)
- Create/update/delete WBSElements; `set_wbs_element_progress` (work packages; `get_wbs_project` returns the WBS's rolled-up `progress`); `get_wbs_element` returns the element with its placements; `list_work_packages`
- Get, list, create, update and delete Activity Networks, and the dependencies they show
- Task links: `link_task_to_work_package` (replaces the old link), `unlink_task_from_work_package`, `list_task_work_package_links` (of a project: the task or the work package belongs to it; optionally one plan, task and/or work package; `WBSService.listTaskLinks`); also `wbsWorkPackageId` of `create_task` and `update_task` (null unlinks); `set_task_progress`; `create_work_package_tasks` (a task for each work package of a WBS, as **Create tasks…**)
- WBS dependencies: `list_wbs_dependencies`, `add_wbs_dependency`, `link_wbs_elements` (FS chain), `update_wbs_dependency`, `delete_wbs_dependency`
- REST: `GET /api/wbs-elements/:id/placements`, `GET /api/wbs-elements/:id/tasks`, `GET /api/projects/:projectId/work-package-usage`, `PUT /api/items/:id/wbs-link`, `GET /api/projects/:projectId/work-packages`, `GET/POST /api/wbs-projects/:id/dependencies`, `POST /api/wbs-projects/:id/dependencies/chain`, `POST /api/wbs-projects/:id/tasks`, `PUT/DELETE /api/wbs-dependencies/:id`

Resources:
- `planning://project/{id}/wbs/{wbsProjectId}` — read-only WBS tree
- `planning://project/{id}/activity-network/{networkId}` — read-only network structure

---

## 15. Products

A project has **products**: documents, products, parts, software and drawings (`PRODUCT_TYPES`). Types: `/shared/src/product.types.ts`; rules: `/server/domain/products.ts`; service: `ProductService`.

| Entity | Description |
|---|---|
| **Product** | `projectId`, `title`, `description`, `progress` (percent, missing = 0; `ProgressField` in the dialog, a badge in the panel, a column in the product list), `productType`, `source` (free text, default `"Project"`, e.g. `"GFI"`) and `configurations`: its configuration identifiers (revisions, versions, baselines), each `{ id, identifier, description? }`, stored on the product in the user's order. Identifiers are unique per product, ignoring case (`buildConfigurations`). |
| **ProductLink** | A WBS element or a task uses (`INPUT`) or produces (`OUTPUT`) a product, optionally of one configuration (`configurationId`, null = the product in general). Exactly one of `wbsElementId` and `taskId`. Stored with the product's project; queryable by `projectId`, `productId`, `wbsElementId`, `taskId`. The same product, configuration and direction is linked to a target once. |
| **ProductView** | A saved filter: `name`, `description`, `filter: { productTypes, sources }` (empty = any; sources compare ignoring case, `productMatches`). |
| **ProductOverview** (API view, not stored) | A product with one `ConfigurationSummary` per configuration identifier (plus one for links without a configuration, if any): its output and input uses with resolved targets (task: plan, task ID, name, `finish`; WBS element: title and full code in each WBS, the master first; `hidden` for a task in a plan the user cannot read), `createdFrom`/`createdTo` and `multipleOutputTasks` (`summarizeProduct`). |

- **Creation date**: a configuration identifier is created at the end of the task producing it (`taskFinish`: the last instant of the task, a milestone's date). When several tasks produce it, it is flagged (`multipleOutputTasks`, a ⚠ badge) and the date spans the earliest to the latest end. WBS elements have no dates and do not count.
- **Removing a configuration identifier** (the full list is sent on update) keeps its links as links to the product in general (`configurationId: null`). Deleting a product removes its links. Deleting a task (also with its plan), a work package, a summary element or a WBS removes their links (`removeProductLinks`, in the same transaction; `WBSDeleteCascadeInfo.removedProductLinks`).
- **Across the project tree**: a task may use products of any project in its tree (`rootProjectId`); a WBS element only its own project's. The task dialog lists the task's project's products.
- **Access** (`ProductService`): reading needs `project.read`. Products and views are changed by editors of the project's plans, project-wide or of a single plan (`AccessService.requireProjectEditor`); linking a WBS element needs the same; linking a task needs `plan.edit` on the task's plan and read access to the product's project. All changes are audited; task links are logged in the task's project with `itemId`, so they appear in the task's audit log ("Product output added: …").
- **Live updates**: `product`, `productLink`, `productView` events, for task links also to the task's project. The Products panel also reloads on `task`, `plan`, `wbsElement` and `wbsProject` events (names and dates shown).
- **REST**: `GET/POST /api/projects/:id/products`, `GET /api/projects/:id/product-overview`, `GET/PUT/DELETE /api/products/:id`, `POST /api/products/:id/links`, `PUT/DELETE /api/product-links/:id`, `GET /api/items/:id/products`, `GET /api/wbs-elements/:id/products`, `GET/POST /api/projects/:id/product-views`, `PUT/DELETE /api/product-views/:id`.
- **MCP**: `list_products` (filters `productType`, `source`, `viewId`; `details: true` returns the overview), `get_product` (also `details`), `create_product`, `update_product`, `delete_product`, `link_product`, `update_product_link`, `unlink_product`, `list_product_links` (of a task or a WBS element), `list_product_views`, `get_product_view`, `create_product_view`, `update_product_view`, `delete_product_view`; resource `planning://project/{id}/products` (overview and views).

### UI

- **Products panel** (`views/products/ProductsView.tsx`; panel kind `products`, params `{ viewId }`, null = all products): a table with a row group per product (type and source badges, title and Edit open `ProductDialog`) and a line per configuration identifier (identifier with its description; the **Configurations** toggle, `aria-pressed`, hides these lines): Created (`createdText`; ⚠ n tasks), Output of, Input to (a task opens its plan, a WBS element its WBS). Filter chips for types and sources (`ProductFilter`) and a text search. For all products, "Save as view…" opens `ProductViewDialog` with the current filter; in a view, "Save filter", "Reset filter" and "Edit view…".
- **Top bar**: Products → All products, each product view, "+ New product view…". Product views have their own icon (`productView`, a sheet with a funnel); the tab of a view's panel uses it (`tabIconOf`).
- **ProductDialog**: title, type, source (suggestions from the sources in use), description and the configuration identifiers (add, edit, remove; removing asks for confirmation), Delete product.
- **ProductLinksSection** (`Input products` / `Output products`, each change saved at once): in the WBS element form (WBS and activity network panels) and in the task dialog (own tasks, "Products").

## 16. Open decisions

- **SAML** is not implemented: `auth.sso.protocol: "saml"` fails at startup with a clear message. OIDC is implemented. Adding SAML needs a library (e.g. `@node-saml/node-saml`) and a test IdP.
- **Sessions** are kept in server memory: a restart signs everyone out, and the server must run as a single process (also assumed by the in-process event bus for live updates). Multi-instance deployments need a shared session store and event bus.
- **MCP authentication**: OAuth 2.1 (`mcp.oauth`) or the UI's bearer session tokens. OAuth codes and tokens are kept in memory, so after a restart a connected client signs in again; its registration is stored and still valid. Long-lived agent tokens, Client ID Metadata Documents (only dynamic client registration is offered) and rate limiting of the password sign-in (also missing on `/api/auth/login`) are not implemented.
- **Working calendars** are evaluated in UTC (working hours and dates). Per-project time zones are not supported yet.
- **PDF export** is our own dependency-free writer with the built-in PDF fonts, which cover Western European letters only (others become their base letter or "?"). Full Unicode needs an embedded font, and so a decision on a font and perhaps a rendering library.
- **Scheduling across dependencies**: dependencies are stored, drawn and checked (violations are flagged), but successors are not moved automatically (by design: auto-scheduling is out of scope for the Gantt; any future scheduling belongs in `/server/services`).
- **WBS and Activity Networks**: WBS is independent of Plans and not versioned through baselines. Activity Networks are UI-only and do not participate in approval workflows. Linking Tasks to Work Packages is optional; both structures can exist independently or be used together.

## 17. Organizations and resources

A project has any number of **organizations** (organization charts). Types: `/shared/src/organization.types.ts`; rules: `/server/domain/organizations.ts`; service: `OrganizationService`.

| Entity | Description |
|---|---|
| **Organization** | `projectId`, `name`, `description`, `connectors`: how its 2nd and 3rd reporting lines are drawn, per level (`{ "2"?, "3"? }`: `curved` (missing), `straight`, `orthogonal`; `connectorOf`); the panel's link-layer `routing` and the report figure (`connectorPoints`). `lineLabels`: their names per level (`{ "2"?, "3"? }`, at most `MAX_LINE_LABEL` characters; empty ones are not stored; `lineLabelOf`, default "2nd reporting" / "3rd reporting"), used in the panel's legend, link layers, tooltips, menus and forms, and in the report figure's legend and the `orgList` columns. |
| **OrgPosition** | `organizationId`, `parentId` (the position it reports to; null = top), `sortOrder` among its siblings, `title`, `departmentId`, `userId` (holder; null = vacant), `assistant`, `reportsTo`: its 2nd and 3rd reporting lines (`{ managerId, level: 2 \| 3, fromAnchor?, toAnchor?, bends?, span? }`; the anchors (`OrgAnchor`, -1..1 from the box's centre to its sides, as ar-graph-view's `Anchor`) are where the line leaves this position and reaches the manager, missing = facing the other box; `bends` (`OrgPoint[]`, at most `MAX_LINE_BENDS`, as ar-graph-view's edge `bends`) are points it runs through, in panel pixels (a box is `ORG_BOX_SIZE`) relative to the middle between the two boxes' centres, missing = routed automatically; `span` is where the manager's box centre was relative to this position's when they were set (`getNodeBox`)), and `layout` (`auto` \| `tree` \| `list`, missing = auto): how its subordinates are drawn (`isListLayout`; the graph node's `arrange`, row or column, `arrangementOf`; the report figure stacks whole subtrees for a list). Queryable by `projectId`, `organizationId`, `parentId`, `userId`. |
| **Department** | Per project, shared by its organizations: `name` (unique ignoring case), `color` (`#rrggbb`) and `style` (`filled`, `light`, `outline`; `departmentLook` gives fill, border and text colours, used by the panel and the report). |

- **Rules** (`assertPosition`, `assertReportingLines`): the parent is in the same organization, not the position itself or one of its subordinates, and not an assistant; at most `MAX_ORG_DEPTH` (30) levels. An assistant has a parent and no subordinates. A reporting line goes to another position of the organization that is not its primary manager or one of its subordinates, once per manager. A new parent drops a line to it.
- **Holders and resources must be project members** (a role in the project; `assertMembers` in `services/resources.ts`). Only newly added users are checked, so a member who loses their role stays where they are until changed.
- **Delete**: a position's subordinates take its place under its parent (`afterRemoval`; assistants lifted to the top become positions), and lines to it go. An organization goes with its positions and its report elements (`removeFromReports`). A department is removed from its positions.
- **Access**: `project.read` to read; changes by project content editors (`requireProjectEditor`, `canEditContent`). All changes are audited (`create`/`update`/`delete` of `organization`, `orgPosition`, `department`) and emitted as live events.
- **REST**: `GET/POST /api/projects/:id/organizations`, `GET/PUT/DELETE /api/organizations/:id`, `GET/POST /api/organizations/:id/positions`, `GET /api/projects/:id/positions` (all of the project's), `PUT/DELETE /api/org-positions/:id`, `PUT /api/organizations/:id/level-layout` (`{ level, layout }`: every non-assistant position on that level, 1 = top; `setLevelLayout`), `GET/POST /api/projects/:id/departments`, `PUT/DELETE /api/departments/:id`. No MCP tools yet.
- **Storage**: see §9 (file: `organizations/`; SQL: migration `0010_organization`).

### UI

- **Organization panel** (`views/organization/OrgChartView.tsx`; panel kind `organization`, params `{ organizationId }`): ar-graph-view with the `org` layout; `orgGraph.ts` converts positions (template `POSITION_TEMPLATE`: picture or initials, title, holder, department; inline department style; `assistant: true` for assistants) and lines (link layers `reporting2` dashed, `reporting3` dotted; edge id `position|level|manager`).
  - Toolbar: + Position, Departments…, Organization… (`OrganizationDialog`: name, description, name and connector per reporting level), Reporting lines (`aria-pressed`, `setLayerVisible`), Reset layout, legend.
  - Node menu (⋯ or right-click): add subordinate / assistant / position beside, subordinates as a tree / list, move left/right, make assistant/subordinate, add 2nd/3rd reporting (`startLink` on the layer; `edge_added` saves the line), Delete. Dragging a position onto another (`reparent`, `node_reparented`) makes it report there.
  - Selecting a position shows `PositionForm` (title, held by, department, reports to, assistant, subordinates shown as, with "For all on level n", other reporting lines; Save/Reset); selecting lines shows Remove (also the Delete key) and Reset route (anchors and bends). Selected lines have handles (`view.edge_handles` for editors) on their ends, segments and bends: dragging one fires `edge_updated`, saved as the line's anchors and bends (`withRoute`); a double-click on an end's handle resets that end, on a bend's removes it. The report figure ends lines at the same anchors and runs them through the bends, each kept at its place relative to the two boxes' sides (`mapAxis`, per axis; without `span` scaled from `ORG_BOX_SIZE` to its boxes; `connectorPoints`, `routeThrough`). Subordinates in a column are placed as the library's: indented from the manager's left side, the line down near that side (`INDENT`, `SPINE`); automatically whenever none of them has subordinates of its own, even a single one (`isListLayout`, as the `org` preset's `leaves: "column"`). `DepartmentsDialog` edits departments.
- **Resources** (`Task.resourceIds`, `WBSElement.resourceIds` on work packages only, `Product.resourceIds`; at most 100): `ResourcesField` (chips with avatar, a select of project members) in the task dialog, the WBS element form and the product dialog. A resource-only change of a task is not a schedule change (no supersede, like progress).
