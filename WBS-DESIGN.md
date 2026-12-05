# Work Breakdown Structure (WBS) Feature Design

## Overview

Add a hierarchical Work Breakdown Structure (WBS) capability to MUPPS, allowing users to organize project work into a tree of elements from WBS Projects (root) to WBS Work Packages (leaf nodes), with visualization and activity network support using `ar-graph-view`.

## 1. Data Model

### Core WBS Entities

| Entity | Description |
|---|---|
| **WBSProject** | Root level of a WBS. Belongs to one `Project`. Has a name and description. Created with the project or separately. |
| **WBSElement** | A node in the WBS hierarchy. Has a parent (null for WBS Project root). |
| **WBSWorkPackage** | Leaf node of a WBS (zero children). Represents actual work to be performed. |
| **ActivityNetwork** | Named activity network showing WBS Work Packages as nodes with dependencies (edges). Links to a `Project` and optionally a `WBSProject`. |

### WBSElement Fields

```ts
interface WBSElement {
  id: string;                    // UUID
  wbsProjectId: string;          // FK to WBSProject
  parentId: string | null;       // parent WBSElement (null = this is the WBSProject)
  title: string;                 // e.g. "Phase 1", "Requirements"
  code: string;                  // unique within WBSProject, e.g. "1", "1.1", "1.1.2"
  description?: string;          // optional narrative
  wbsIndex: number;              // 1-based index among siblings at this level
  calculatedWBSCode: string;     // computed: concatenated codes, e.g. "1.1.2"
  sortOrder: number;             // position among siblings
  isWorkPackage: boolean;        // true if no children (leaf node)
  
  // Standard fields
  version: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

interface WBSProject {
  id: string;
  projectId: string;             // FK to Project
  name: string;                  // e.g. "Main WBS", "Phase 2 WBS"
  description?: string;
  projectNumber: number;         // root WBS index (e.g. 1, 2, ...)
  sortOrder: number;             // position among WBSProjects in this Project
  
  version: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

interface ActivityNetwork {
  id: string;
  projectId: string;
  wbsProjectId: string | null;   // null = show work packages from all WBSProjects
  name: string;
  description?: string;
  
  // Network display configuration
  viewState?: {
    zoom: number;
    panX: number;
    panY: number;
  };
  
  version: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

// Stored separately from ActivityNetwork, as dependencies/edges
interface ActivityNetworkLink {
  id: string;
  activityNetworkId: string;
  fromWorkPackageId: string;      // FK to WBSElement (work package)
  toWorkPackageId: string;        // FK to WBSElement (work package)
  linkType: "FS" | "SS" | "FF" | "SF";
  lagValue?: number;
  lagUnit?: "h" | "d" | "w" | "mo" | "y";
  
  version: number;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}
```

### Calculated Fields

- **`calculatedWBSCode`** (e.g. "1.2.3"): computed on save from parent chain of `code` values. Stored for display efficiency, recalculated on update.
- **`isWorkPackage`**: derived field (true if no children exist). Stored for filtering performance.

## 2. WBS and Plan Integration

- WBS is **orthogonal** to Plans: a project can have both.
- A Plan's `Task` can optionally link to a WBS Work Package (via `wbsWorkPackageId` field on Task).
- Linking a Task to a Work Package is optional; Tasks remain fully independent.
- Multiple Tasks can link to the same Work Package (Work Package = rolled-up view of execution).
- A Task cannot link to a non-leaf WBS Element (only Work Packages).

## 3. User Interface

### WBS Panel (Dockview)

- **New panel type** in the Project panel's structure tree: "WBS" section shows WBSProjects.
- Opens a "WBS Editor" panel with:
  - **Tree view**: hierarchical display of WBS Project → Elements → Work Packages
  - **Add/Edit/Delete** element buttons and dialogs
  - Drag-to-reorder siblings (`sortOrder`)
  - Indent/outdent to move a node under another node (if target is not a Work Package)
  - **Task links**: show how many Tasks link to each Work Package

### WBS Dialog

- **Create/Edit WBSElement**: 
  - Title, Code, Description
  - Automatic `calculatedWBSCode` display (read-only)
  - Parent selection (if not root; cannot be a sibling Work Package)
  - WBS Index computed from sort position
  
- **Create/Edit WBSProject**:
  - Name, Description
  - Project Number (top-level index)

### Activity Network Panel

- **New panel type**: "Activity Network" (created from menu or Dockview)
- Shows WBS Work Packages as nodes (rectangular boxes)
- Drawn by **ar-graph-view** (`ar-graph-view-react` package)
- Nodes are clickable → show Work Package details, Task links
- **Edges** represent dependencies (FS, SS, FF, SF with lags)
- Users can:
  - **Add link**: click source → target Work Package
  - **Edit link**: click edge → edit type, lag
  - **Delete link**: right-click edge
  - **Pan/zoom**: built-in to ar-graph-view
  - **Filter by WBSProject**: dropdown or toggle (if Activity Network scoped to one)

## 4. Business Rules

### WBS Element Hierarchy

- **WBSProject** can have many root-level WBSElements (or just one, depending on design).
- Each WBSElement (except root) has exactly one parent.
- **No cycles**: a node cannot be its own ancestor.
- **Code uniqueness**: `code` unique within WBSProject (siblings can have the same code, but parent + code is unique across the tree).
- **Leaf detection**: a WBSElement with no children is a Work Package.
- **Indent/outdent rules**:
  - Cannot indent into a sibling that is a Work Package (leaf).
  - Cannot move a node under one of its own descendants.

### Work Package Linking

- A Work Package can be linked to multiple Tasks across different Plans.
- Unlinking a Task from a Work Package is always allowed.
- Deleting a Work Package **cascades**:
  - Removes all Task links to it.
  - Removes it from any Activity Networks.
  - Removes all edges connected to it.

### Activity Network

- Cannot add a link that would create a cycle (if treating the network as a DAG).
- **Link type conflicts**: if two overlapping paths have conflicting lag semantics, the system **allows it** (the user is responsible for resolving). No auto-scheduling.
- Deleting an Activity Network does **not** delete WBS Elements or Tasks.
- Activity Networks are **UI-only**: not part of the approval workflow. Changes to Activity Networks are not affected by baselines or change requests.

## 5. Storage

### FileAdapter

```
projects/<projectId>/
  wbs/
    projects/<wbsProjectId>.json     # WBSProject
    elements/<wbsElementId>.json     # WBSElement
    activityNetworks/<networkId>.json
    activityNetworkLinks.json        # all links in the project
```

### SqlAdapter

New tables:
- `wbs_project`: WBSProject entities
- `wbs_element`: WBSElement entities (includes parent FK, sortOrder, isWorkPackage)
- `activity_network`: ActivityNetwork entities
- `activity_network_link`: ActivityNetworkLink edges

New columns on `plan_item` (Task):
- `wbs_work_package_id` (nullable FK to wbs_element, only valid if that element isWorkPackage=true)

Queryable fields:
- `wbs_project.projectId`
- `wbs_element.wbsProjectId`, `wbs_element.parentId`, `wbs_element.isWorkPackage`
- `activity_network.projectId`, `activity_network.wbsProjectId`

## 6. API Endpoints

### WBS Management

```
GET    /api/projects/:id/wbs                    # list WBSProjects
POST   /api/projects/:id/wbs                    # create WBSProject
GET    /api/wbs/:id                              # get WBSProject with tree
PATCH  /api/wbs/:id                              # update WBSProject
DELETE /api/wbs/:id                              # delete WBSProject + all elements

GET    /api/wbs-elements/:id                    # get one WBSElement
PATCH  /api/wbs-elements/:id                    # update (title, code, description, parentId, sortOrder)
DELETE /api/wbs-elements/:id                    # delete element + cascade

POST   /api/wbs-elements                        # create new WBSElement (parent, wbsProjectId, etc.)
POST   /api/wbs-elements/:id/reorder            # move up/down among siblings
POST   /api/wbs-elements/:id/indent             # indent under sibling above
POST   /api/wbs-elements/:id/outdent            # outdent one level
```

### Activity Network

```
GET    /api/projects/:id/activity-networks      # list networks
POST   /api/projects/:id/activity-networks      # create
GET    /api/activity-networks/:id               # get with links
PATCH  /api/activity-networks/:id               # update metadata (name, description, viewState)
DELETE /api/activity-networks/:id               # delete

POST   /api/activity-networks/:id/links         # add link
PATCH  /api/activity-network-links/:id          # update link
DELETE /api/activity-network-links/:id          # delete link
```

## 7. MCP Support

Add tools to MCP for:
- List WBSProjects of a project
- Get WBS tree (with Work Packages leaf-only view)
- Create/update WBSElements
- Get Activity Networks and their structure
- Add/update Activity Network links

Resources:
- `planning://project/{id}/wbs/{wbsProjectId}` — read-only WBS tree
- `planning://project/{id}/activity-network/{networkId}` — read-only network structure

## 8. Access Control

- WBS CRUD requires `project.edit` on the Project (same as Plan edit).
- Creating/editing Activity Networks requires `project.edit`.
- Linking a Task to a Work Package requires `plan.edit` on the Task's Plan.

## 9. Audit Log

All WBS changes logged:
- `create_wbs_project`, `update_wbs_project`, `delete_wbs_project`
- `create_wbs_element`, `update_wbs_element`, `delete_wbs_element` (with cascade info)
- `create_activity_network`, `update_activity_network`, `delete_activity_network`
- `create_activity_network_link`, `update_activity_network_link`, `delete_activity_network_link`
- `link_task_to_work_package`, `unlink_task_from_work_package`

## 10. Implementation Priority

1. **Phase 1**: WBS data model, storage (file + SQL), basic CRUD endpoints
2. **Phase 2**: WBS panel UI (tree view, add/edit/delete, indent/outdent)
3. **Phase 3**: Task linking to Work Packages
4. **Phase 4**: Activity Network data model, storage, CRUD
5. **Phase 5**: Activity Network visualization with ar-graph-view
6. **Phase 6**: MCP tools and resources
7. **Phase 7**: E2E tests

## 11. Dependencies

- **ar-graph-view-react**: React wrapper for ar-graph-view (new dependency)
- No other new dependencies; use existing storage, service, and UI patterns

## 12. Notes

- WBS and Plans are **completely independent** data structures. A project can use one, both, or neither.
- Baselines, Change Requests, and Approvals apply to **Plans**, not WBS. The WBS is not versioned through baselines.
- Activity Networks are **UI state only**, not part of project history. Deleting or modifying them does not create audit log entries that require approval.
- The `ar-graph-view` library is used for visualization; actual dependency logic is managed by the server (Activity Network links in storage).
