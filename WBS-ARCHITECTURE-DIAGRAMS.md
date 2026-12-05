# WBS Feature — Architecture Diagrams

## 1. Data Model Relationships

```
┌─────────────────────────────────────────────────────────────────┐
│                           Project                               │
│  (existing entity)                                              │
└──────┬────────────────────────────────────────────┬─────────────┘
       │ 1:N                                        │ 1:N
       │                                            │
       ▼                                            ▼
┌──────────────────┐                      ┌──────────────────┐
│   WBSProject     │◄─────────────────────│       Plan       │
│                  │                      │                  │
│ • name           │                      │ • name           │
│ • projectNumber  │                      │ • type           │
│ • sortOrder      │                      └──────┬───────────┘
└────────┬─────────┘                             │ 1:N
         │ 1:N (tree hierarchy)                  │
         │                                       ▼
         ▼                                   ┌──────────┐
┌──────────────────┐                        │   Task   │
│   WBSElement     │◄───────────────────────│          │
│                  │                        │ [NEW]    │
│ • code           │                        │ wbs_work │
│ • calculatedWBS  │                        │ _package │
│ • isWorkPackage  │                        │ _id (FK) │
│ • parentId (FK)  │                        └──────────┘
│ • sortOrder      │
└────────┬─────────┘
         │ 0:N children
         │ (self-referential)
         │
         └─ if isWorkPackage=true (leaf)
            ▲
            │
            └─ Linked by Tasks
               │ 0:N (many Tasks can link
               │      to same Work Package)
               │
         (cascade delete
          removes Task links)
         
┌──────────────────────────┐
│   ActivityNetwork        │  (project or WBSProject scoped)
│                          │
│ • name                   │
│ • wbsProjectId (or null) │
│ • viewState (UI state)   │
└────────┬─────────────────┘
         │ 1:N (edges)
         │
         ▼
┌──────────────────────────┐
│  ActivityNetworkLink     │  (edge/dependency)
│                          │
│ • linkType (FS/SS/FF/SF) │
│ • lagValue               │
│ • lagUnit                │
│ • from: Work Package ID  │
│ • to: Work Package ID    │
│                          │
│ [allows cycles]          │
└──────────────────────────┘
```

## 2. WBS Hierarchy Example

```
WBSProject (projectNumber=1)
│ name="Main WBS"
│
├─ WBSElement (code="1", calculatedWBSCode="1")
│  │ title="Phase 1"
│  │ isWorkPackage=false (has children)
│  │
│  ├─ WBSElement (code="1", calculatedWBSCode="1.1")
│  │  │ title="Requirements"
│  │  │ isWorkPackage=false (has children)
│  │  │
│  │  ├─ WBSWorkPackage (code="1", calculatedWBSCode="1.1.1")
│  │  │  │ title="Gather Requirements"
│  │  │  │ isWorkPackage=true (leaf)
│  │  │  │
│  │  │  └─ [Linked Tasks: Task #15 (Plan A), Task #22 (Plan B)]
│  │  │
│  │  └─ WBSWorkPackage (code="2", calculatedWBSCode="1.1.2")
│  │     │ title="Document Requirements"
│  │     │ isWorkPackage=true (leaf)
│  │     │
│  │     └─ [Linked Tasks: Task #18 (Plan A)]
│  │
│  └─ WBSElement (code="2", calculatedWBSCode="1.2")
│     │ title="Design"
│     │ isWorkPackage=false (has children)
│     │
│     ├─ WBSWorkPackage (code="1", calculatedWBSCode="1.2.1")
│     │  │ title="Architecture Design"
│     │  │ isWorkPackage=true (leaf)
│     │  │
│     │  └─ [Linked Tasks: Task #25 (Plan A)]
│     │
│     └─ WBSWorkPackage (code="2", calculatedWBSCode="1.2.2")
│        │ title="UI/UX Design"
│        │ isWorkPackage=true (leaf)
│        │
│        └─ [Linked Tasks: Task #30 (Plan B)]
│
└─ WBSElement (code="2", calculatedWBSCode="2")
   │ title="Phase 2"
   │ isWorkPackage=false (has children)
   │
   └─ WBSWorkPackage (code="1", calculatedWBSCode="2.1")
      │ title="Implementation"
      │ isWorkPackage=true (leaf)
      │
      └─ [Linked Tasks: Task #35 (Plan A), Task #40 (Plan C)]
```

## 3. Activity Network Visualization

```
Activity Network "Phase 1 Dependencies"
(wbsProjectId = "phase-1-wbs" / or null for all)

    ┌─────────────────────┐
    │ Gather Requirements │ (Work Package 1.1.1)
    │                     │
    └──────────┬──────────┘
               │ FS+2d (Finish-Start, 2-day lag)
               │
               ▼
    ┌─────────────────────┐
    │ Document Requirements│ (Work Package 1.1.2)
    │                     │
    └──────────┬──────────┘
               │ SS+1d (Start-Start, 1-day lag)
               │
       ┌───────┴──────────┐
       │                  │
       ▼                  ▼
   ┌────────────┐    ┌────────────┐
   │ Architecture│    │ UI/UX      │
   │  Design    │    │  Design    │
   │ (1.2.1)    │    │  (1.2.2)   │
   │            │    │            │
   └─────┬──────┘    └─────┬──────┘
         │ FF-1d           │ FF (cycle possible)
         │                 │
         └────────┬────────┘
                  │
                  ▼
           ┌──────────────┐
           │Implementation│ (Work Package 2.1)
           │              │
           └──────────────┘
           
[ar-graph-view renders this as:
 - Rectangular nodes (Work Packages)
 - Directed edges (dependencies)
 - Labels with lag (e.g., "FS+2d")
 - User can drag nodes, pan, zoom
 - Right-click to edit/delete edges
 - Cycles are allowed]
```

## 4. UI Panel Layout

```
┌─────────────────────────────────────────────────────────────┐
│                     Dockview Workspace                      │
│                                                             │
│  ┌────────────────────┐  ┌──────────────────────────────┐  │
│  │   Project Panel    │  │    WBS Editor Panel          │  │
│  │  (existing)        │  │    (new)                     │  │
│  │                    │  │                              │  │
│  │  • Projects tree   │  │  WBS Projects:               │  │
│  │  • Plans (grouped) │  │  ☑ Main WBS                  │  │
│  │  • Timelines       │  │    └─ ► Phase 1              │  │
│  │  • Reports         │  │       └─ ► Phase 1.1         │  │
│  │  • Approvals       │  │          ├─ ☑ 1.1.1 (📌)    │  │
│  │  • Users           │  │          │  Links: 2 Tasks  │  │
│  │  • Settings        │  │          └─ ☑ 1.1.2 (📌)    │  │
│  │                    │  │             Links: 1 Task   │  │
│  │  WBS (new):        │  │       └─ ► Phase 1.2         │  │
│  │  ☑ Main WBS        │  │          └─ ☑ 1.2.1 (📌)    │  │
│  │  ☑ Phase 2 WBS     │  │                              │  │
│  │                    │  │  Buttons: [+ New] [Edit]     │  │
│  │  Timelines (new):  │  │            [Delete] [Indent] │  │
│  │  ○ Phase 1 Network │  │            [Outdent] [Move↑] │  │
│  │  ○ Full Schedule   │  │            [Move↓]           │  │
│  │                    │  │                              │  │
│  └────────────────────┘  │  Right-click menu:           │  │
│                          │  • Add Element               │  │
│  ┌────────────────────┐  │  • Edit                      │  │
│  │  Gantt Panel       │  │  • Delete                    │  │
│  │  (existing)        │  │  • Move Up/Down              │  │
│  │  [shows Tasks]     │  │  • Indent/Outdent            │  │
│  └────────────────────┘  └──────────────────────────────┘  │
│                                                             │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  Activity Network Panel (new)                          │ │
│  │  [ar-graph-view visualization]                         │ │
│  │                                                        │ │
│  │    [Gather Requirements] ---FS+2d--→ [Document Req]   │ │
│  │                                              │          │ │
│  │                            [Architecture] ◄─┼─► [UI/UX]│ │
│  │                                   │          │         │ │
│  │                                   └──────────┴────→     │ │
│  │                                     [Implementation]   │ │
│  │                                                        │ │
│  │  [Zoom: -/+] [Fit] [Pan] [Filter: All WBS Projects]  │ │
│  └────────────────────────────────────────────────────────┘ │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

## 5. API Endpoint Flow

```
Client Request
       │
       ├─ GET    /api/projects/:id/wbs                    (list WBSProjects)
       │
       ├─ POST   /api/projects/:id/wbs                    (create WBSProject)
       │  └─ → WBSService.createWBSProject()
       │      └─ → StorageAdapter.save(WBSPROJECT, ...)
       │
       ├─ GET    /api/wbs/:id                             (get WBSProject + tree)
       │  └─ → WBSService.getWBSTree(id)
       │      └─ → Recursively hydrate elements
       │
       ├─ PATCH  /api/wbs/:id                             (update WBSProject)
       ├─ DELETE /api/wbs/:id                             (delete with cascade)
       │
       ├─ POST   /api/wbs-elements                        (create WBSElement)
       │  └─ → WBSService.createElement()
       │      ├─ Check no cycles
       │      ├─ Compute calculatedWBSCode
       │      ├─ Set isWorkPackage=false
       │      └─ → StorageAdapter.save(WBSELEMENT, ...)
       │
       ├─ PATCH  /api/wbs-elements/:id                    (update)
       ├─ DELETE /api/wbs-elements/:id                    (delete with cascade)
       │  └─ → WBSService.deleteElement()
       │      ├─ Remove Task links
       │      ├─ Remove from Activity Networks
       │      ├─ Remove edges from networks
       │      └─ Audit log cascade info
       │
       ├─ POST   /api/wbs-elements/:id/indent             (indent under sibling)
       │  └─ → WBSService.indentElement()
       │      ├─ Check target not a Work Package
       │      ├─ Check no cycles
       │      └─ Update parentId, sortOrder
       │
       ├─ POST   /api/wbs-elements/:id/outdent            (outdent one level)
       ├─ POST   /api/wbs-elements/:id/reorder            (move up/down)
       │
       ├─ POST   /api/projects/:id/activity-networks      (create)
       │  └─ → ActivityNetworkService.create()
       │      └─ → StorageAdapter.save(ACTIVITYNETWORK, ...)
       │
       ├─ GET    /api/projects/:id/activity-networks      (list)
       ├─ GET    /api/activity-networks/:id               (get + links)
       ├─ PATCH  /api/activity-networks/:id               (update metadata)
       ├─ DELETE /api/activity-networks/:id               (delete, keep WBSs)
       │
       ├─ POST   /api/activity-networks/:id/links         (add link/edge)
       │  └─ → ActivityNetworkService.addLink()
       │      ├─ Validate both are Work Packages
       │      ├─ Allow cycles (user responsible)
       │      └─ → StorageAdapter.save(ACTIVITYNETWORKLINK, ...)
       │
       ├─ PATCH  /api/activity-network-links/:id          (update link)
       ├─ DELETE /api/activity-network-links/:id          (delete link)
       │
       ├─ PATCH  /api/items/:id                           (update Task)
       │  │ with wbsWorkPackageId set/cleared
       │  └─ → ItemService.update()
       │      ├─ Validate target is Work Package
       │      ├─ Audit: link_task_to_work_package
       │      └─ → StorageAdapter.save(TASK, ...)
       │
       └─ [All requests go through access control middleware]
           └─ Check project.edit, plan.edit, etc.
```

## 6. Data Flow: Creating and Linking a Work Package

```
1. User Creates WBSElement via WBS Panel
   │
   ├─ POST /api/wbs-elements
   │  {
   │    wbsProjectId: "proj-1-wbs",
   │    parentId: "elem-phase-1",
   │    title: "Requirements Gathering",
   │    code: "1",
   │    sortOrder: 1
   │  }
   │
   └─ WBSService.createElement()
      ├─ Compute calculatedWBSCode from parentId chain: "1.1.1"
      ├─ Set isWorkPackage = false (initially)
      ├─ Validate no cycles
      ├─ Validate code uniqueness (parentId + code)
      ├─ StorageAdapter.transaction()
      │  └─ Save WBSElement with isWorkPackage=false
      └─ Audit: create_wbs_element
         [now element exists but has no children, so could be a Work Package]

2. User Links a Task to the Work Package
   │
   ├─ Click Task #15 in Gantt
   ├─ Open Task dialog
   ├─ Click "Work Package" dropdown
   ├─ Select "1.1.1 - Requirements Gathering"
   │
   └─ PATCH /api/items/task-15
      {
        wbsWorkPackageId: "elem-1-1-1"
      }
      │
      └─ ItemService.update()
         ├─ Validate target WBSElement
         │  └─ Check isWorkPackage=true (is a leaf)
         ├─ StorageAdapter.transaction()
         │  └─ Save Task with wbsWorkPackageId set
         ├─ Audit: link_task_to_work_package
         │  { taskId: "task-15", workPackageId: "elem-1-1-1" }
         └─ Emit change event to workspace
            [UI updates Task dialog, WBS panel shows link count]

3. If Another Task Added to Same Work Package
   │
   └─ Task #22 also links to elem-1-1-1
      └─ WBS Panel shows "Requirements Gathering: 2 Tasks"
         [both are in different Plans (Plan A, Plan B)]

4. User Deletes the Work Package (elem-1-1-1)
   │
   └─ DELETE /api/wbs-elements/elem-1-1-1
      │
      └─ WBSService.deleteElement()
         ├─ Find all Task links
         ├─ Find in Activity Networks
         ├─ Find Activity Network edges connected to it
         ├─ StorageAdapter.transaction()
         │  ├─ Clear Task #15.wbsWorkPackageId (audit: unlink_task_to_work_package)
         │  ├─ Clear Task #22.wbsWorkPackageId (audit: unlink_task_to_work_package)
         │  ├─ Remove from Activity Networks
         │  ├─ Delete all connected edges
         │  └─ Delete WBSElement
         └─ Audit: delete_wbs_element
            {
              elementId: "elem-1-1-1",
              cascade: {
                removedTaskLinks: 2,
                removedFromNetworks: 1,
                removedLinks: 3
              }
            }
```

## 7. Storage Transaction Boundaries

```
Scenario: User indents an element (move under sibling above)

WBSService.indentElement(elementId)
  │
  └─ StorageAdapter.transaction((tx) => {
      // All operations in this transaction are atomic
      
      ├─ tx.get(WBSELEMENT, elementId)
      │  └─ Read target element
      │
      ├─ tx.get(WBSELEMENT, parentId)
      │  └─ Read current parent
      │
      ├─ Validate:
      │  ├─ Sibling above exists and is not a Work Package
      │  ├─ Would not create a cycle
      │  └─ Would not move under a descendant of this element
      │
      ├─ tx.query(WBSELEMENT, { parentId: "new-parent-id" })
      │  └─ Get all siblings in new location
      │
      ├─ Recompute positions among new siblings
      │
      ├─ tx.save(WBSELEMENT, updatedElement)
      │  └─ Update element with new parentId, sortOrder, calculatedWBSCode
      │
      └─ [Only commit if all operations succeed]
         [If any fails, entire transaction rolls back]
      
      └─ Outside transaction:
         └─ Emit change event
         └─ Audit: update_wbs_element { field: "parentId", ... }
    })
```

---

## Key Architectural Principles

### 🏢 Layered Architecture
- **UI Layer**: React components (WBS Panel, Activity Network Panel)
- **Service Layer**: Business logic (WBSService, ActivityNetworkService)
- **Storage Layer**: StorageAdapter (FileAdapter, SqlAdapter)
- **Domain Layer**: Pure rules (cycle detection, hierarchy validation)

### 🔄 Consistency Guarantees
- **Transactions**: All writes are atomic; either entire operation succeeds or rolls back
- **Versioning**: Optimistic locking prevents concurrent modification conflicts
- **Cascading**: Related data cleaned up consistently (Task links, Network participation)
- **Audit Trail**: Every change immutably logged

### ♻️ Reusable Patterns
- Same StorageAdapter interface for file and SQL backends
- Same access control checks (project.edit, plan.edit)
- Same audit logging framework
- Same MCP tool/resource patterns

### 🚀 Scalability Considerations
- Queryable fields indexed in SQL (wbsProjectId, parentId, isWorkPackage)
- Stored computed fields (calculatedWBSCode, isWorkPackage) avoid tree traversals
- Activity Networks are independent documents (no cross-project joins)
- Pagination supported via standard query limits

