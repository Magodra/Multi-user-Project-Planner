# WBS Feature Quick Reference

## Entity Relationships

```
Project (1)
  ├── WBSProject (N)
  │   └── WBSElement (tree)
  │       ├── WBSElement (parent-child)
  │       └── ...
  │           └── WBSWorkPackage (leaf: isWorkPackage=true)
  │
  └── Plan (N)
      └── Task (N)
          └─ wbsWorkPackageId (optional FK)

ActivityNetwork (project-scoped or WBSProject-scoped)
  └── ActivityNetworkLink (N)
      ├── fromWorkPackageId (FK to WBSElement with isWorkPackage=true)
      └── toWorkPackageId (FK to WBSElement with isWorkPackage=true)
```

## Key Fields

| Entity | Key Field | Meaning |
|---|---|---|
| WBSProject | `projectNumber` | Root index (e.g., 1, 2) for top-level WBSElements |
| WBSElement | `code` | Local ID (e.g., "1", "1.1") unique within WBSProject |
| WBSElement | `calculatedWBSCode` | Full hierarchical code (e.g., "1.1.2") |
| WBSElement | `isWorkPackage` | Derived: true if no children (leaf node) |
| WBSElement | `wbsIndex` | 1-based position among siblings |
| WBSElement | `sortOrder` | Reorder position among siblings |
| Task | `wbsWorkPackageId` | Optional link to work package (FK to WBSElement) |
| ActivityNetworkLink | `linkType` | FS, SS, FF, SF |

## Hierarchy Examples

```
WBSProject (projectNumber=1)
├─ WBSElement (code="1", calculatedWBSCode="1")
│  ├─ WBSElement (code="1", calculatedWBSCode="1.1")
│  │  └─ WBSWorkPackage (code="1", calculatedWBSCode="1.1.1", isWorkPackage=true)
│  └─ WBSElement (code="2", calculatedWBSCode="1.2")
│     ├─ WBSWorkPackage (code="1", calculatedWBSCode="1.2.1", isWorkPackage=true)
│     └─ WBSWorkPackage (code="2", calculatedWBSCode="1.2.2", isWorkPackage=true)
└─ WBSElement (code="2", calculatedWBSCode="2")
   └─ WBSWorkPackage (code="1", calculatedWBSCode="2.1", isWorkPackage=true)
```

## Common Operations

### Create WBSProject
```
POST /api/projects/:projectId/wbs
{ name: "Main WBS", description: "...", projectNumber: 1 }
```

### Create WBSElement
```
POST /api/wbs-elements
{
  wbsProjectId: "...",
  parentId: "...",              // null for root under WBSProject
  title: "Phase 1",
  code: "1",
  description: "...",
  sortOrder: 1
}
// Server computes: wbsIndex, calculatedWBSCode, isWorkPackage
```

### Indent WBSElement
```
POST /api/wbs-elements/:id/indent
// Moves element to be last child of sibling above
// Error if target is a Work Package or would create cycle
```

### Outdent WBSElement
```
POST /api/wbs-elements/:id/outdent
// Moves element to be right after its parent
```

### Link Task to Work Package
```
PATCH /api/items/:taskId
{ wbsWorkPackageId: "..." }
// Requires: target is a WBSElement with isWorkPackage=true
```

### Create Activity Network
```
POST /api/projects/:projectId/activity-networks
{
  name: "Phase 1 Network",
  wbsProjectId: "...",          // or null for all work packages
  description: "..."
}
```

### Add Activity Network Link
```
POST /api/activity-networks/:networkId/links
{
  fromWorkPackageId: "...",
  toWorkPackageId: "...",
  linkType: "FS",
  lagValue: 2,
  lagUnit: "d"
}
// Allows cycles (user responsible)
```

## Access Control

| Action | Required Role | Scope |
|---|---|---|
| Create/update/delete WBSProject | `project.edit` | Project |
| Create/update/delete WBSElement | `project.edit` | Project |
| Create/update/delete Activity Network | `project.edit` | Project |
| Link Task to Work Package | `plan.edit` | Plan (of the Task) |

## Storage Locations

### FileAdapter
```
data/projects/<projectId>/wbs/
  projects/
    <wbsProjectId>.json
  elements/
    <wbsElementId>.json
  activityNetworks/
    <networkId>.json
  activityNetworkLinks.json
```

### SqlAdapter
```
wbs_project (projectId, sortOrder queryable)
wbs_element (wbsProjectId, parentId, isWorkPackage, sortOrder queryable)
activity_network (projectId, wbsProjectId queryable)
activity_network_link (activityNetworkId, fromWorkPackageId, toWorkPackageId queryable)
plan_item.wbs_work_package_id (nullable)
```

## UI Components

| Panel | Type | Purpose |
|---|---|---|
| WBS Editor | Dockview panel | Tree view, add/edit/delete, indent/outdent, reorder, Task links count |
| Activity Network | Dockview panel | Visualization using ar-graph-view, add/edit/delete edges, pan/zoom |

## Audit Log Events

| Event | Triggered | Cascades |
|---|---|---|
| `create_wbs_project` | POST /api/projects/:id/wbs | |
| `update_wbs_project` | PATCH /api/wbs/:id | |
| `delete_wbs_project` | DELETE /api/wbs/:id | Deletes all elements, Activity Networks |
| `create_wbs_element` | POST /api/wbs-elements | |
| `update_wbs_element` | PATCH /api/wbs-elements/:id | Recomputes calculatedWBSCode if parentId changed |
| `delete_wbs_element` | DELETE /api/wbs-elements/:id | Removes Task links, Activity Network entries, edges |
| `create_activity_network` | POST /api/.../activity-networks | |
| `update_activity_network` | PATCH /api/activity-networks/:id | |
| `delete_activity_network` | DELETE /api/activity-networks/:id | Removes edges, but NOT work packages |
| `create_activity_network_link` | POST /api/.../links | |
| `update_activity_network_link` | PATCH /api/activity-network-links/:id | |
| `delete_activity_network_link` | DELETE /api/activity-network-links/:id | |
| `link_task_to_work_package` | PATCH /api/items/:id (set wbsWorkPackageId) | |
| `unlink_task_from_work_package` | PATCH /api/items/:id (clear wbsWorkPackageId) | |

## MCP Tools

```
list_wbs_projects(projectId) → [WBSProject]
get_wbs_tree(wbsProjectId) → WBSProject with nested elements
create_wbs_element(wbsProjectId, parentId, title, code, ...) → WBSElement
update_wbs_element(id, ...) → WBSElement
delete_wbs_element(id) → void
get_activity_network(id) → ActivityNetwork with links
list_activity_networks(projectId) → [ActivityNetwork]
add_activity_network_link(...) → ActivityNetworkLink
update_activity_network_link(id, ...) → ActivityNetworkLink
delete_activity_network_link(id) → void
```

## MCP Resources

```
planning://project/{id}/wbs/{wbsProjectId}
  → WBSProject tree (read-only)

planning://project/{id}/activity-network/{networkId}
  → ActivityNetwork with links (read-only)
```

## Important Notes

⚠️ **WBS is independent of Plans** — not affected by baselines, Change Requests, or approvals

⚠️ **Activity Networks are UI-only** — changes do not create audit entries requiring approval

⚠️ **No auto-scheduling** — links can have cycles; validation is minimal

⚠️ **Cascading deletes** — deleting a Work Package removes Task links and Activity Network participation

⚠️ **Leaf detection** — WBSElement with no children is a Work Package; adding a child changes isWorkPackage to false

⚠️ **Code uniqueness** — `code` is unique within WBSProject siblings; `calculatedWBSCode` is the full path
