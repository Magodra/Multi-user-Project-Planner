# Changelog

All notable changes to the Multi-user Project Planning System. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions are released with `npm version <version>` (see CLAUDE.md §12).

## Unreleased

### Added

- **Maximize a panel**: the button at the right of each group's tabs, or a double-click on a tab, fills the workspace with that group and restores it again.
- **Tab menu**: right-click a tab to maximize or restore it, float it above the other panels, or close it, the other tabs or all tabs of its group.
- **Create tasks for all work packages**: "Create tasks…" in a WBS's form creates a task in a chosen plan for each work package (in a summary element's form: each work package below it), optionally skipping work packages that already have tasks, and linking and scheduling the tasks like the work packages' dependencies. Also as the MCP tool `create_work_package_tasks`.

### Changed

- The "+ Task" button under a work package's connected tasks is blue, like the other "+" buttons.

## 0.2.0

### Added

- **Routing reporting lines.** In the organization chart, a selected 2nd or 3rd reporting line can be routed by dragging its segments and bends (ar-graph-view 0.4). The route is stored with the line, moves along with the boxes, and is followed in the report's organization chart. "Reset route" replaces "Reset ends".
- **Names for reporting lines.** The Organization dialog names the 2nd and 3rd reporting lines (e.g. "Functional"), used in the chart's legend, menus and forms, and in reports.
- **Change log and version handling**: this file, and `npm version <version>` for releases.
- **Version on the sign-in page**, in the lower right corner, updated by each release.

### Changed

- ar-graph-view 0.4.0 (was 0.1.0).

### Fixed

- The report's organization chart lists subordinates like the panel: a single subordinate without subordinates of its own is listed too, and lists are indented from the manager's left side.

## 0.1.0

First version: projects in a hierarchy with any number of plans; tasks with IDs, progress, predecessors and dependency checks; external tasks used in other plans under MONITOR or AGREEMENT; Estimated, Current and Agreed tracks, baselines and branches with change requests and approvals; Gantt, timeline, calendar, WBS, activity network, products, members and organization chart panels in a Dockview workspace; project metrics; reports as HTML, PDF and CSV; file and SQL backends (SQLite, PostgreSQL, SQL Server, MariaDB); local, LDAP and OIDC sign-in with invitations; an MCP server with optional OAuth; a client that runs hosted or from `file://`.
