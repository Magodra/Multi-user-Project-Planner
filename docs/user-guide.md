# User guide

This guide is for people who plan and approve work in the planner. If the planner is not installed yet, start with [Getting started](getting-started.md).

## Concepts

- **Project**: the top level. Projects can have subprojects, so a programme can hold several projects. A project has a name, a free-text type, a description and an active flag.
- **Plan**: a project has any number of plans, for example a contract plan agreed with a customer, an internal plan and a reporting plan.
- **Task**: the single item type in a plan. Its kind follows from its data:
  - a **milestone** has zero duration;
  - an **activity** has subtasks, and its dates span them;
  - a **task** is everything else.
- **Tracks**: every plan has three versions of its schedule:
  - **Estimated** is the live working plan and can be edited freely;
  - **Current** is what the team has committed to internally;
  - **Agreed** is what has been agreed with other parties.

  Tasks move from Estimated to Current to Agreed through approvals.

- **Baselines**: named snapshots of a plan, and what-if branches you can edit separately.
- **Internal and external tasks**: an internal task lives in one plan only. An external task is owned by one plan and can be used, live, in other plans, also in other projects of the same project tree.

## Signing in and the Projects page

Sign in with the account your administrator gave you. Depending on the setup, this is a local password, your directory (LDAP) password, or single sign-on.

With local passwords:

- **Invited** by an administrator: you get an email with a link. Open it, choose a password and you are signed in. The email also tells you your username.
- **Create an account**: if the sign-in page offers it, enter a username, display name and email. You get an email with a link to set your password. A new account is in no project yet: create one, or ask an administrator to add you.
- **Forgotten password or expired link**: ask a system administrator to send you a new link by email. Open it and choose a new password. A link works once, for a limited time (72 hours unless your administrator changed it).

**Your profile:** click your name at the top of the Projects page, the Users page or a project to change your picture, display name, email and phone number. Everyone who can sign in can see them. With LDAP or single sign-on, your name and email are updated from there each time you sign in.

The Projects page lists your projects as a tree:

- **Expand and collapse** a project with ▸ / ▾ to show or hide its subprojects. The tree remembers what you expanded, also after you sign in again. Projects start collapsed.
- **Create a project** with **+ Project** at the top. It becomes a top-level project unless you choose a parent project.
- **Edit** a project to change its name, type, description, parent or active flag.
- **Inactive projects** are hidden, together with their subprojects, unless **Show inactive projects** is checked. Deactivating a project changes nothing else: its data stays and it can still be used.

Click a project's name to open its workspace.

## The workspace

The workspace shows any number of panels side by side. Drag a panel's tab to dock it next to, above or below another one, or into another group of tabs. The layout is saved automatically for you and this project.

To give one panel the whole workspace, click the maximize button at the right of its tabs, or double-click its tab; do the same to put it back. Right-click a tab for more: **Maximize** (or **Restore**), **Float** (the panel floats above the others; drag its tab back into a group to dock it again), **Close**, **Close Others** and **Close All**.

The top bar opens panels. Each kind of panel has its own icon, shown on the top-bar button, on the panel's tab and in the project structure tree. A menu closes when you choose an item, click elsewhere or press Esc.

| Menu              | Opens                                                                      |
| ----------------- | -------------------------------------------------------------------------- |
| Plans             | The Gantt chart of a plan, or **+ New plan…** (name, type and description) |
| Timelines         | An existing timeline, or **+ New timeline**                                |
| WBS               | A work breakdown structure, or **+ New WBS…**                              |
| Activity networks | An activity network of work packages, or **+ New activity network…**       |
| Products          | **All products**, a saved product view, or **+ New product view…**         |
| Organizations     | An organization chart of the project, or **+ New organization…**           |
| Calendar          | A calendar of the plans' tasks                                             |
| Approvals         | Your approval inbox; the number shows how many requests wait for you       |
| Reports           | Saved report definitions                                                   |
| Project           | The project structure: plans, WBS, products, timelines and subprojects     |
| Members           | Who has which role in the project; adding members and inviting users       |

**+ New plan…** creates the plan in the current project and opens its Gantt chart. The person who creates a plan becomes its owner.

The tabs at the left of the top bar show the open project. **Projects** goes back to the Projects page, and **Users** (for administrators) to the Users page.

## The Project panel

The structure tree starts at the current project. Under each project you see its plans, then (for the current project) its WBSes, activity networks, **Products** and product views, its organizations, then its timelines, then its subprojects. Click a WBS, an activity network, Products or a product view to open it; an activity network shows which WBS's codes it uses, a product view its filter. Projects, plans, WBSes, activity networks and product views show their description under their name.

**Edit** on a row changes it in a dialog: a plan's name, type, description and working days; a WBS's title and description (its project number, and whether it is the master WBS, are changed in the WBS panel, by clicking the WBS itself); an activity network's name and description, or **Delete activity network**, which keeps the work packages and dependencies; a product view's name, description and filter, or **Delete product view**, which keeps the products; an organization's name and description, or **Delete organization**, with all its positions. Expand a subproject to see its plans.

- Click a plan or timeline to open it, also when it belongs to a subproject. A subproject's panels are titled with the subproject's name.
- **+ Project** at the top creates a subproject of the current project; choose another parent in the dialog to place it elsewhere. The button is shown to the project's administrators.
- Click a subproject's name to switch to that project's own workspace.
- **⚠ n** next to a plan or project means it has dependency problems (see [Dependencies](#dependencies)). Hover it to see the list.
- **Edit** next to a plan changes its name, type, description and [working days](#working-days), or deletes it. Deleting is permanent and asks for confirmation. It is refused while:
  - the plan's tasks are used in other plans;
  - change requests involving the plan are open;
  - the plan has locked baselines.

### Metrics

Below the tree, **Metrics** shows numbers of the current project (its subprojects are not included) in widgets:

- **Project statistics**: the number of tasks (including milestones and activities), work packages, products and positions in the project's organizations.
- **WBS size**, **Task size**, **Product size** and **Resource size**: graphs of the number of WBS work packages, tasks, products and organization positions over time. Point at a graph to read the number on a day, and choose the period at the top of the widget.
- A **green line** shows how many of them are done: work packages, tasks and products at 100% progress (an activity counts while all its subtasks are done), and positions held by a project member. Changes made before this was recorded are dated to the item's last change.

Arrange the widgets as you like: drag a widget by its title onto another to take its place, **↔** makes it wider or narrower, and **×** removes it. **+ Widget** adds a removed widget again. The layout is your own and is saved for each project.

## Work breakdown structure (WBS)

Open a WBS from **WBS** in the top bar, or create one with **+ New WBS…**. The WBS panel draws the structure from the top down: the WBS itself on top, then its elements, each with its code in the upper left corner.

A project can have several WBSes, each arranging the same work in its own way: one by organisation, another by product, and so on. There are two kinds of element:

- **Work packages** are the units of work. They are shared: every work package of the project is in **every WBS** and in every activity network. A work package added in one WBS appears standalone at the top level of the others, ready to be placed there. Its title and description are the same everywhere; its place, and so its code, differs per WBS.
- **Summary elements** (shaded) group elements. They belong to one WBS only, and only they have sub-elements.

**Codes** (such as `2.3.1`) follow from the hierarchy: each number is an element's place among its siblings, from the top down. They cannot be edited. When elements are added, moved or deleted, the codes of the elements after and below them change as well.

One WBS of the project is the **master WBS**: to begin with, the first one created. Its codes name the work packages everywhere outside a WBS, such as in the task dialog, in products and in an activity network of every WBS. In the other WBSes a work package shows its own code there, followed by its master code in brackets: `2.1 (1.3)`. To choose another master, click that WBS itself (the top box), check **Master WBS** and save; the former master is cleared. If the master is deleted, the first created of the others takes over.

- **⋯** on an element (shown when you point at it), or a right-click, opens its menu. All changes to the structure are made here:
  - **Add work package**, **Add summary element** (as sub-elements; summary elements only), **Add sibling**
  - **Move up**, **Move down** (order among siblings), **Indent** (under the summary element above), **Outdent** (one level up)
  - **Link to…** (see dependencies below)
  - **Delete…**. A work package is deleted from every WBS and activity network; its tasks are unlinked and its dependencies removed. A summary element is deleted with the summary elements below it; the work packages below it stay, at the top level of this WBS.

  On the WBS itself the menu offers **Add work package** and **Add summary element**.

- **Drag an element onto another** to build the hierarchy: hold it over the target until the target gets a dashed green outline, then let go. On a summary element it becomes its last sub-element; on the WBS itself it moves to the top level; on a work package it goes right after it, under the same parent. Sub-elements move along. The codes follow. Each WBS is arranged on its own: dragging in one WBS does not change the others.
- A new element comes last (**Add sibling**: right after the element) and is selected at once: its title is ready to type over in the form; press Enter to save it. **+ Work package** and **+ Summary** above the graph add one at the top level.
- **Click an element** to edit it in the form beside the graph (below it in a narrow panel): title, description and, for a work package, its **progress** in percent (type it or click **0%** … **100%**), then **Save**.
- **Progress** is shown in each element's upper right corner. A summary element's progress is the mean of the work packages below it, and the WBS's (on the top box) the mean of all the project's work packages.
- Summary elements and work packages are drawn the same size. Below its lower right corner each work package shows three icons: **input products** (an arrow into a box), **output products** (an arrow out of a box) and **connected tasks** (Gantt bars). An icon is coloured when the work package has any, and dimmed when it has none; point at it to see how many.
- **Link a task** to a work package by dragging it from a plan's Task List onto the work package in the graph. The work package's form lists its **Connected tasks** from every plan, with their dates; click one to open its plan. To remove a link, choose (none) under **WBS work package** in the task's dialog.
- **+ Task** next to **Connected tasks** creates a new task for the work package. Choose the **Plan** at the top of the task dialog; the plan you chose last is chosen again next time. The task is named after the work package and linked to it. When the work package depends on other work packages that have tasks, those tasks are filled in as its **predecessors**, with the dependency's type and lag; tasks that are not in the chosen plan cannot be predecessors there, and the dialog names them.
- **Create tasks…** in the WBS's own form (click the WBS at the top of the graph) creates a task for every work package of the WBS at once, in the WBS's order. Choose the **Plan**, the **Start**, and the **Duration** and **Unit** every task gets. **Skip work packages that already have tasks (in any plan)** leaves those out; uncheck it to give them another task. **Link the tasks like the work packages' dependencies** links each new task to the tasks of the work packages it depends on, in that plan (new or existing), with the dependency's type and lag, and starts it as early as these allow, never before the start. Dependencies with summary elements are not used, and existing tasks are not changed. The dialog tells how many tasks will be created. A summary element's form has **Create tasks…** too (below **Save**, and in its ⋯ menu; the WBS's ⋯ menu has it as well): it does the same for the work packages below that summary element, at any depth. Their tasks are still linked to the tasks of work packages elsewhere in the WBS that they depend on.
- **Click the WBS itself** (the top box) to edit its title, number and description, and to make it the master WBS, in the same form, then **Save**. There you also find **+ Work package** and **+ Summary** (top level) and **Delete WBS…**, which deletes the WBS with its summary elements; the work packages stay in the other WBSes.
- A summary element's form has **+ Work package** and **+ Summary** too: they add a sub-element to it.
- **Input products** and **Output products** in an element's form list the products it uses and produces (see [Products](#products)). Pick a product and, optionally, one of its configuration identifiers, then **Add input** or **Add output**; change the configuration in the list, or × to remove it.
- The arrow buttons at the top of an element's form move it: **↑** / **↓** one place among its siblings, **←** one level up (right after its parent), **→** under the summary element above it. A button is greyed out where the move is not possible.

### Dependencies between WBS elements

A dependency says that one element (the successor) follows another (the predecessor): Finish-to-Start (FS), Start-to-Start (SS), Finish-to-Finish (FF) or Start-to-Finish (SF), with an optional lag (negative: a lead). A dependency between two work packages applies to the whole project: it is shown in every WBS and activity network. A dependency with a summary element belongs to that element's WBS.

- **Link** above the graph links the selected elements with Finish-to-Start dependencies, in the order you selected them: Ctrl+click selects several. With one element selected, **Link** (or **Link to…** in its menu or form) waits for you to click the element that follows it; Esc cancels.
- The form lists the element's **incoming** (predecessors) and **outgoing** (successors) dependencies. Change a dependency's type, lag and lag unit there; × removes it. Click the other element's name to go to it.
- **Click a dependency** (its arrow or label) to select it; Ctrl+click selects more. The form beside the graph shows its predecessor and successor, its type and lag to change, and **Delete dependency**. The Delete key deletes the selected dependencies too.
- **Reset layout** above the graph (also in activity networks) puts elements you dragged aside back in their place and fits the graph in the panel.
- **Dependencies** above the graph shows or hides them in the WBS. They are drawn as dashed arrows labelled with their type and lag, such as `FS+2d`.
- Refused: a dependency between an element and its own summary or sub-elements, the same dependency twice, and dependencies that would make a loop. Moving an element into the branch of an element it is linked to is refused too: remove the dependency first.

### Activity networks

An **activity network** (top bar: **Activity networks**) shows the project's work packages and the dependencies between them, with the codes of one WBS (for a network of every WBS, those of the master WBS). Summary elements that take part in a dependency are shown too. The network uses the WBS's dependencies, so a dependency added in the WBS appears in its networks and the other way round.

- **Link**, and **Link to…** in a node's menu, add dependencies as in the WBS; click a dependency to change or delete it.
- **Click an element** to edit it, and its dependencies, in the same form as in the WBS.
- It stays up to date: elements and dependencies added or removed in the WBS, also by other users, appear at once.

## Products

**Products** are what the project's work uses and produces: documents, products, parts, software and drawings. A product has a title, a type, a description, a **progress** in percent and a **source**: where it comes from. The source is "Project" unless you give another one, such as "GFI" for government-furnished items or a supplier's name.

A product has any number of **configuration identifiers**: its revisions, versions or baselines, such as "Rev A", "1.2.0" or "PDR baseline". Each identifier is used once per product.

Everyone in the project sees its products. Anyone who edits the project's plans (for the whole project or one plan) can add, change and delete products and product views, and link them to WBS elements; linking a task needs the right to edit the task's plan.

- Open **Products → All products** in the top bar, or **Products** in the Project panel. **+ Product** adds one; click a product's title or **Edit** to change it, add or remove configuration identifiers, or delete it. A removed configuration identifier is no longer used by the tasks and WBS elements linked to it: they keep the product without an identifier.
- **WBS elements and tasks use products as inputs and produce them as outputs**, optionally of one configuration identifier. Set this in the WBS panel's element form, or in the task dialog's **Products** section (own tasks). A task can use the products of its own project.
- Under each product, one line per configuration identifier shows:
  - **Configuration**: the identifier with its description.
  - **Created**: the end date of the task that produces it (the last day of the task; a milestone's date).
  - **⚠ n tasks** when several tasks produce the same configuration identifier: usually a mistake. The creation date then spans the first to the last of their end dates.
  - **Output of** and **Input to**: the tasks (plan, task ID and name) and WBS elements (title, and code in the master WBS, or for a summary element in its own) producing and using it. Click one to open its plan or WBS; hover it for the task's end date or the element's code in each WBS.

  Links without a configuration identifier are listed on a last line, **No configuration**. **Configurations** in the toolbar hides these lines, to see only the products, and shows them again.

- Filter by **Types** and **Sources** (nothing checked: all), or search titles, descriptions, identifiers and their descriptions.

### Product views

A **product view** is a saved filter with a name, such as "GFI documents": only documents from the source GFI. Product views are listed under **Products** in the top bar and in the Project panel, with their own icon.

- Create one with **Products → + New product view…**, or set the filter in the Products panel and click **Save as view…**.
- In a product view's panel, change the filter and click **Save filter** to keep it (**Reset filter** goes back), or **Edit view…** to rename the view, change its description or delete it.

## Organizations

An **organization** is an organization chart of the project: who reports to whom. A project can have any number of them, for example the project team, the steering committee and the supplier's team. Everyone in the project sees them; anyone who edits the project's plans can change them.

Create one with **Organizations → + New organization…** in the top bar (name and description). It opens in its own panel.

- **Positions**: each box is a position with a **title**, optionally the **project member** who holds it (shown with their profile picture or initials, and name; otherwise "Vacant") and a **department**. **+ Position** adds one at the top. Click a position to edit it in the form beside the chart, then **Save**. Only members of the project can hold a position; a member who loses their role keeps it until it is changed.
- **Primary reporting** is the chart's hierarchy: a position is drawn under the position it **reports to**. Change it in the form, or drag a position onto another and hold it there until it is marked.
- **Assistants** are drawn beside the line down from the position they assist, above its subordinates. An assistant has no subordinates of its own.
- **2nd and 3rd reporting**: a position can also report to other positions, for example functionally to a quality manager. 2nd reporting is drawn dashed, 3rd reporting dotted. Add a line in the form (**Other reporting lines**), or with **Draw 2nd reporting…** / **Draw 3rd reporting…** and a click on the other position. Click a line to select it; **Remove** or the Delete key removes it. A selected line has round handles on its ends: drag one around its box to choose where the line starts or ends (for example to keep it clear of other boxes); double-click a handle to let it face the other box again. You can also route the line yourself: drag the handles on its segments. On a line with right angles a segment moves across (for example to lead the line around other boxes); on a straight or curved line the dot in the middle of a segment adds a bend there, and a bend's handle moves it (double-click it to remove the bend). **Reset route** lets the line find its own way again. The ends and bends are saved, move along when the boxes move, and are used in reports too. **Reporting lines** in the toolbar hides and shows them. **Organization…** in the toolbar (or Edit in the Project panel) chooses how each kind of line is drawn: **Curved** (the default), **Straight** or **Right angles**. There you can also give each kind of line a name, for example "Functional" instead of "2nd reporting"; leave it empty for the default. The name is used in the legend above the chart, in menus and forms, and in reports (the legend of the organization chart and the columns of the positions list). The organization chart in reports uses the same choices.
- **Tree or list**: a position's subordinates are drawn as a **tree** (in a row below it) or a **list** (in an indented column, each with its own subordinates). **Automatic** draws a tree, but a list when none of them has subordinates. Choose it under **Subordinates shown as** in the form, or with **Subordinates as a tree** / **as a list** in the ⋯ menu. **For all on level n** gives every position on the same level of the organization that choice at once, for example a tree at the top and lists further down.
- **The ⋯ menu** on a position (or a right-click) adds a subordinate, an assistant or a position beside it, chooses a tree or a list for its subordinates, moves it left or right among its siblings, makes it an assistant or a subordinate, draws reporting lines and deletes it. When a position is deleted, its subordinates move up to the position it reported to.
- **Departments** are shared by all organizations of the project. **Departments…** sets each one's name, colour and style: **Filled** (the colour), **Light** (a light tint with a coloured border) or **Outline** (a coloured border). A deleted department is removed from its positions.

### Resources

Project members can be assigned as **resources** to tasks (task dialog), work packages (the WBS element form) and products (product dialog). Choose a member under **Resources**; **×** removes one. Only members of the project can be added.

## The Members panel

**Members** in the top bar lists who has which role in the project, laid out like the Products panel: a line per member with their picture, name, the positions they hold in the project's organization charts, and their email and phone, and under it a line per role (with its plan).

- **Roles**: check one or more roles to show only members with those roles (and only those role lines). None checked shows everyone.
- **Search**: finds members by name, username, email, phone, position or plan.
- **Roles** (toggle): hides or shows the role lines under each member, for a short list of names.

Project administrators can:

- **+ Member**: give a user who already has an account a role for the whole project or for one plan.
- **+ User** (with local passwords): invite a new user into the project by email. You get a warning if the username or email belongs to an existing user.
- **Remove** a role.

## Gantt chart

The Gantt chart shows a plan's tasks with their hierarchy, task IDs and predecessors. Drag the line between two column headings to make a column wider or narrower; the width stays while the panel is open.

**Tasks**

- **+ Task** adds a task. Double-click a bar or row to open the task dialog.
- Drag a bar to move it; drag its end to change the duration.
- Select a task and use ↑ / ↓ to move it among its siblings. The task's ID does not change.
- Select a task and use → (indent) to make it a subtask of the task above it, or ← (outdent) to move it up one level, right after its current parent. This works for external tasks used in the plan too. A task cannot be indented under a milestone, under an external task, or under a task it is linked to by a dependency.
- Select a task and use the delete button to remove it, after confirmation.

The task dialog sets the task's:

- name;
- start, duration and unit (hours, days, weeks, months, years);
- progress: how much is done, in percent. Type it, or click **0%**, **25%**, **50%**, **75%** or **100%**;
- parent;
- ownership (internal or external);
- predecessors;
- notes.

The Gantt's table shows each task's ID, name, start, duration, progress and predecessors.

Activity dates come from their subtasks and cannot be edited directly. So does an activity's progress: the mean of its subtasks' progress, where longer tasks count more. The bars show the done part darker. Progress is not a change to the schedule: it needs no approval, also for tasks used under AGREEMENT. The progress of an external task is set in its owner plan.

**Viewing**

- Zoom with **−** / **+** or Ctrl + mouse wheel. The scale goes from hours to years.
- **Fit** shows the whole plan; **Today** scrolls to today's date. The red line is today.
- **Baselines** draws one or more baselines (Agreed, Current, Estimated or a snapshot) as outlines behind the bars. Earlier or later dates are colour-coded.
- **Task List** opens the plan's tasks as a list. **Baselines & approvals** opens the plan's baselines and change requests.

### Working days

Each plan has its own working days, Monday to Friday by default. To change them, click **Edit** next to the plan in the Project panel and check the days from Monday to Sunday. Plan owners and project administrators can do this, and at least one day must be checked.

- Durations and lags in hours and days count working days only. A 6-day task that starts on a Monday ends on the next Monday in a Monday–Friday plan, and on Saturday when Saturday is a working day.
- The Gantt chart shades the other days when its columns are days or hours; so does the plan in a report.
- When you change the days, tasks planned in hours or days keep their start and duration and get a new end date, and activities follow. Tasks in weeks, months or years do not change, and neither do baselines.
- Open change requests for a task that gets a new end date are superseded. For tasks used under AGREEMENT in other plans, the new end date is proposed to those plans.

### Dependencies

Every task has an ID, shown in the first column. A task's predecessors are written in the **Predecessors** field as a list of entries separated by `;` or `,`:

| Entry    | Meaning                                                       |
| -------- | ------------------------------------------------------------- |
| `4`      | Starts when task 4 finishes (finish-to-start)                 |
| `4FS+3d` | Starts 3 working days after task 4 finishes                   |
| `2SS-1w` | Starts 1 week before task 2 starts (a negative lag is a lead) |
| `7FF`    | Finishes when task 7 finishes                                 |
| `5SF`    | Finishes when task 5 starts                                   |

- **Units:** `h`, `d`, `w`, `mo` and `y`. Without a unit, the lag is in the task's own unit.
- **Working time:** hours and days count working time on the plan's calendar, skipping its non-working days and holidays.
- **Drawing links:** you can also draw a link between two bars in the chart.
- **Not allowed:** dependencies cannot form a loop, and a task cannot depend on its own activity or subtasks.

The planner does not move tasks for you. A successor that starts or finishes too early is flagged instead: its link is drawn red and the task gets a **⚠ DEP** badge, whose tooltip explains the problem. Starting later than needed (slack) is fine.

## External tasks

Make a task **external** (Ownership in the task dialog) to use it in other plans. The owner plan stays in charge of it. Other plans see its current values live and can compare them with their own agreed baseline.

**Using a task in another plan**

- Drag a task from a plan's **Task List** onto another plan's Gantt or Task List. This adds it there as a MONITOR reference. Dropping an internal task asks whether to make it external first.
- Or open the task dialog and use **Use in another plan**. It lists the plans that already use the task, and adds it to another plan of the project tree with a chosen type.

**How a reference shows up**

- In the receiving plan, the reference is placed among the local tasks: at the top level or under a local task. It gets a local ID there, so local tasks can depend on it.
- It is shown as "Name (from _Owner plan_)". The **EXT** badge's tooltip lists the plans that use the task.
- In the owner plan, the task also shows **AGR** and/or **MON** for how other plans use it. A task can have both, and each badge's tooltip lists the plans of that type.
- An external activity is shown as an activity, with its full length.

**Reference types**

| Type      | In the receiving plan                                                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| MONITOR   | The task follows the owner and cannot be changed. You see changes and variance markers.                                         |
| AGREEMENT | Changing the task's dates or name sends a proposal to the owner plan. Until the owner decides, it is drawn as a dashed outline. |

If a task is used under AGREEMENT, its owner can't simply move it either. A change to its dates or duration in the owner plan, by dragging or in the dialog, is sent to the plans using it under AGREEMENT. It's drawn as a dashed outline until they have all approved, and then the task moves. A rejection leaves the task as it was. The name, notes and hierarchy are not affected and change at once.

The type is set per reference. The task dialog in the owner plan, and the external-task dialog in the receiving plan, can upgrade a MONITOR reference to AGREEMENT. The task's current agreed values carry over, so no new approval round is needed. The owner's dialog can also downgrade an AGREEMENT reference back to MONITOR.

## Baselines and approvals

Open **Baselines & approvals** from a plan's Gantt toolbar.

- **Acceptance:** **Request whole plan: Estimated → Current** asks to accept the whole plan into Current. To accept a single task, use the task dialog: **Request: Estimated → Current** or **Request: Current → Agreed**.
- **Snapshots:** **Snapshot (locked)** saves the current state as a named, read-only baseline.
- **What-if branches:** a branch is an editable copy of the plan for trying alternatives. A branch can be promoted to the live plan through an approval, or deleted.
- **Compare:** compare the live plan with any baseline.
- **Change requests:** the plan's requests and their status.

Every request is a **change request** that needs approval from the parties involved:

- **Estimated → Current:** approval by the plan's owners.
- **Current → Agreed:**
  - for internal tasks, approval by the plan's approvers;
  - for an external task, by the owner and every plan using it;
  - for a task on an AGREEMENT reference, by all parties to the link.

A request is accepted completely or not at all. A new change to a task with an open request supersedes the old request.

**Deciding**

- Requests waiting for you are listed in the **Approvals** panel, for this project and its subprojects. Choose **Approve** or **Reject**.
- The task dialog also lists the open requests for that task, with the same buttons.
- Approving and rejecting are only possible in the planner itself, never through an AI assistant.

If a recipient rejects an external task that is already in Current, the task stays in Current but is marked **rejected** until a new request is approved or the task changes.

## Timelines

A timeline is a picture of selected tasks over time, for example for a roadmap or a status report. It shows the tasks themselves, not copies, so it always reflects the plans.

- **Create one** with **Timelines → + New timeline**. Set its name, start, end and scale. The timeline ends when the end date begins. A typed date is saved when you press Enter or leave the field. If the span is too long for the scale (more than 1,000 hours or days), the next coarser scale is drawn.
- **Add tasks** by dragging them from a plan's **Task List** onto a row. A timeline can show tasks from any project you can read.
- **Rows** have an editable name and can be moved up and down.
- **Areas:** each row has three. Callouts above the timeline, bars on the timeline, and callouts below.
- **Rearranging:** drag an entry to another line, area or row. Drop a bar on the thin line above or below the others to start a new line.
- **Callouts** can be placed freely: drag the label where you want it, and it stays there. A line connects it to its task on the timeline.
- **Milestones** are drawn as ◆ followed by their name.
- **Pending approval:** a task with a pending request shows a **PEND** badge. A change proposed from another plan is also drawn as a dashed outline at the proposed dates: a rectangle, or a diamond if it proposes zero duration. A task shown as a callout has its outline on the edge of the timeline. Hover the task to see the details.
- **Removing:** hover an entry and choose × to remove it from the timeline. The task itself is not affected.

## Calendar

The calendar shows tasks as events and milestones as markers, by day, week, month or year.

## Reports

A report is built from elements: pieces of the project in the order you choose. Choose **+ Report** in the Reports panel, give the report a name, and it opens in edit mode.

### Building a report

The available elements are on the left. Drag one into the report, or click it to add it last:

- **Text and pictures**: your own headings, texts and pictures.
- **Pages**: an index, page breaks, headers and footers (see [Pages of the PDF](#pages-of-the-pdf)).
- **Project content**: you choose in the element's settings which one it shows. If the project has only one, it is already chosen.
  - **Plan**: a plan as its Gantt panel shows it: the task columns with progress and predecessors, bars, dependencies (red when the successor is too early), proposed dates, compared baselines and the today line. The chart is fitted to the width of the page. Status badges are not shown.
  - **WBS**: a work breakdown structure as a graph, arranged like its panel: the top level in a row and the elements below in columns. When the top level is wider than the page, it continues in another row. Its settings have a caption, shown below the graph, and **Dependencies between the elements**, which is off to begin with.
  - **Work packages**: a table for each work package, in the order and with the codes of the chosen WBS. Its rows show the WBS code, title and progress; the description; the resources; the incoming and outgoing dependencies; the connected tasks, with plan, task ID and dates (tasks in plans you cannot read are only counted); and the input and output products, with their configuration identifier. Summary elements are left out. In the PDF a table is kept on one page when it fits.
  - **Timeline**: a timeline with its bars and callouts.
  - **Organization chart**: an organization as a chart, arranged as in its panel (trees and lists), with pictures or initials, titles, names and department colours, its reporting lines and a legend. Large organizations are scaled down to the page, or split between levels. Its settings have a caption.
  - **Activity network**: the work packages from left to right in the order of their dependencies. Those without dependencies are listed below. The arrangement is made for the report and does not follow the places in the panel. Long networks are scaled down to the page, so use a large page in landscape.
- **Lists**: a **Task list** (the tasks of all plans, or of one), a **WBS list** (the elements of a WBS with codes and descriptions), a **Product list** (all products), each saved product view, a **Member list** (the project's members with their roles, email and phone) and an **Organization list** (an organization's positions in order, with holder, department, whom they report to, 2nd and 3rd reporting, email and phone).
- **Project metrics**: the widgets of the Project panel (Project statistics, WBS size, Task size, Product size, Resource size), with the green line of completed work packages, tasks and products, and of positions with a resource.

Drag an element by its title to move it, or use the up and down arrow keys on it. **×** removes it. **Settings** on an element changes:

- its heading;
- for plans, WBSes, timelines and activity networks, which one is shown;
- for plans and task lists, the period and the baselines to compare with. A task list can also be limited to one plan, some kinds of tasks, or names containing a text;
- for product lists, whether each configuration identifier has its own line;
- for graphs, the period;
- for a **Heading**, its text and level (1 is a chapter). The headings of other elements are on level 2;
- for a **Text**, the text. Line breaks are kept;
- for a **Picture**, the image file, its width, its position and a caption shown below it. Large images are scaled down when you choose them.

Changes are saved at once. **Edit** in the list of reports opens a report again. When a plan, WBS, timeline, activity network or product view is deleted, it also disappears from the reports.

### Pages of the PDF

These elements set up the pages of the PDF. The preview is one long page and marks where they count: each header where it starts, and its footer after the last page it counts for, so normally at the end of the report.

- **Page break** starts a new page. Its page size (A3, A4, A5, Letter or Legal) and orientation count until another page break, or a header and footer, changes them. Pages are A4 landscape to begin with. If the first page break has no content before it, it does not add a page but sets up the first one. To leave the first page with only the report's name, add two page breaks at the start.
- **Index** lists the report's headings with their page numbers. Click a line to go to the heading.
- **Header and footer** has a left, center and right area at the top and bottom of the page. It counts from the page break before it (or from the first page) until a page break followed by another header and footer. Its page size and orientation start on the same page. So for a front page without a header, add a page break after the front page and put the header and footer after it. Reports without this element have their name and the page number in the footer.
- **No front page** is for reports whose front page is made elsewhere: page numbers start at 2, and the number of pages includes the front page.

In headers and footers you can write variables:

| Variable    | Shows                                                                                  |
| ----------- | -------------------------------------------------------------------------------------- |
| `$page`     | The page number                                                                        |
| `$pages`    | The number of pages                                                                    |
| `$date`     | The date the report was made                                                           |
| `$report`   | The report's name                                                                      |
| `$project`  | The project's name                                                                     |
| `$baseline` | The baselines that the report's plans and task lists are compared with                 |
| `$user`     | Who made the report                                                                    |
| `$span`     | Nothing: it joins the area with the next one, for a text that is too long for one area |

For example, `Page $page of $pages`. All except `$page`, `$pages` and `$span` also work in the headings, texts and captions you write.

### Preview and export

- **Preview** shows the report below; in edit mode it follows your changes.
- **PDF** exports the whole report.
- **CSV** is for lists. A report whose only content is one list can be exported as CSV as a whole; an index, page breaks, headers and footers do not matter. In other reports, each list has its own **CSV** button in edit mode.

A report always shows the current data. The same report and the same data give the same result; only the graphs, which end today, the today line in plans, and the variables `$date` and `$user` can differ.

## Roles

What you can do depends on your role in the project or plan:

| Role       | Can                                                                 |
| ---------- | ------------------------------------------------------------------- |
| VIEWER     | Read the project and its plans                                      |
| APPROVER   | Read, and decide approvals assigned to the role                     |
| EDITOR     | Also edit plans and WBSes, create baselines and change requests     |
| PLAN_OWNER | Also manage plans (link types, deleting plans); approves by default |
| ADMIN      | Everything in the project, including members and subprojects        |

A role can be given for the whole project or for one plan. WBSes, activity networks and products belong to the project: anyone who edits at least one of its plans can change them. Others see them without the buttons for changing them. Your administrator can also give roles through your directory groups.

Project administrators add people on the **Users** page (the tab next to **Projects**) or in the **Members** panel. With local passwords they can also invite new users there by email. See [Server administration](admin-guide.md#the-users-page).
