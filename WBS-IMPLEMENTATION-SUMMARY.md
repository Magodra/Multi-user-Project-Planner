# WBS Feature Implementation Summary

## What Was Added

A comprehensive Work Breakdown Structure (WBS) design has been integrated into MUPPS to allow users to organize project work hierarchically, independent of Plans.

### Key Components

**1. Data Model** (Section 1 of WBS-DESIGN.md)
- **WBSProject**: Root level (name, description, projectNumber, sortOrder)
- **WBSElement**: Tree nodes with:
  - `title`, `code` (unique within WBSProject), `description`
  - `wbsIndex` (1-based position among siblings)
  - `calculatedWBSCode` (computed: concatenated codes, e.g. "1.2.3")
  - `isWorkPackage` (true if no children; derived but stored for performance)
  - `sortOrder` (for reordering siblings)
  - `parentId` (null for WBSProject level)
  - Standard: id, version, createdAt/By, updatedAt/By
- **ActivityNetwork**: Contains WBS Work Packages as nodes with optional dependencies
- **ActivityNetworkLink**: Edges with linkType (FS/SS/FF/SF), lagValue, lagUnit

**2. WBS ⟷ Plans Integration**
- Orthogonal: projects can use Plans, WBS, both, or neither
- Task gets optional `wbsWorkPackageId` FK (can only link to leaves)
- One Work Package can be linked by multiple Tasks across Plans
- Unlinking always allowed; deleting Work Package cascades (removes Task links and Activity Network references)

**3. User Interface**
- **WBS Editor Panel** (new Dockview panel)
  - Tree view: WBSProject → Elements → Work Packages
  - Add/Edit/Delete element dialogs
  - Indent/outdent, reorder (up/down) among siblings
  - Shows Task link count per Work Package
  - Right-click context menu
  
- **Activity Network Panel** (new Dockview panel)
  - Nodes: WBS Work Packages (rectangular boxes)
  - Edges: Dependencies (FS/SS/FF/SF with lags)
  - Drawn by **ar-graph-view** (new library dependency)
  - User can add/edit/delete edges, pan, zoom
  - Scoped to one WBSProject or project-wide

**4. Business Rules**
- **Hierarchy**: No cycles, code uniqueness per WBSProject, leaf detection
- **Indent/outdent**: Cannot indent into Work Package, cannot create cycles
- **Access**: `project.edit` for WBS CRUD; `project.edit` for Activity Networks; `plan.edit` for Task linking
- **Activity Networks**: UI-only, not versioned through baselines, no approval workflow
- **Link cycles**: Allowed; user is responsible (no auto-scheduling)

**5. Storage**

**FileAdapter**:
```
projects/<projectId>/wbs/
  projects/<wbsProjectId>.json
  elements/<wbsElementId>.json
  activityNetworks/<networkId>.json
  activityNetworkLinks.json
```

**SqlAdapter**: New tables
- `wbs_project` (queryable: projectId, sortOrder)
- `wbs_element` (queryable: wbsProjectId, parentId, isWorkPackage, sortOrder)
- `activity_network` (queryable: projectId, wbsProjectId)
- `activity_network_link` (queryable: activityNetworkId, fromWorkPackageId, toWorkPackageId)
- `plan_item` gets new column: `wbs_work_package_id`

**6. API Endpoints**
- WBS: GET/POST `/projects/:id/wbs`, GET/PATCH/DELETE `/wbs/:id`
- Elements: GET/PATCH/DELETE `/wbs-elements/:id`, POST `/wbs-elements`, POST `/wbs-elements/:id/{reorder,indent,outdent}`
- Activity Networks: CRUD at `/projects/:id/activity-networks`, `/activity-networks/:id`, `/activity-networks/:id/links`

**7. MCP Support**
- Tools: list WBSProjects, get WBS tree, CRUD WBSElements, get/list Activity Networks, CRUD links
- Resources: `planning://project/{id}/wbs/{wbsProjectId}`, `planning://project/{id}/activity-network/{networkId}`

**8. Audit Log**
- Logged: `create_wbs_project`, `update_wbs_project`, `delete_wbs_project`
- Logged: `create_wbs_element`, `update_wbs_element`, `delete_wbs_element` (with cascade info)
- Logged: Activity Network and link CRUD
- Logged: `link_task_to_work_package`, `unlink_task_from_work_package`

## Files Updated

1. **CLAUDE.md** (Section 14 added)
   - Comprehensive WBS documentation integrated into main guide
   - Sections on entities, fields, integration, hierarchy rules, UI, business rules, storage, audit log, MCP, and open decisions

2. **WBS-DESIGN.md** (new)
   - Detailed design document with implementation priorities
   - Phased rollout (Phase 1–7) from data model through E2E tests
   - Full technical specifications for all aspects

## Key Design Decisions

✅ **WBS is independent of Plans** — orthogonal structures, can exist alone or together

✅ **ActivityNetworks are UI-only** — not versioned, not part of approval workflows

✅ **No auto-scheduling** — links can have cycles; user is responsible for validity

✅ **Cascading deletes** — deleting a Work Package removes its Task links and Activity Network participation

✅ **Calculated fields stored** — `calculatedWBSCode` and `isWorkPackage` stored for query/display efficiency

✅ **ar-graph-view for visualization** — new library dependency for Activity Network rendering

## Implementation Roadmap

1. **Phase 1**: WBS data model, FileAdapter, SqlAdapter, basic CRUD endpoints
2. **Phase 2**: WBS UI panel (tree view, add/edit/delete, indent/outdent/reorder)
3. **Phase 3**: Task linking to Work Packages
4. **Phase 4**: Activity Network data model, storage, CRUD
5. **Phase 5**: Activity Network visualization (ar-graph-view integration)
6. **Phase 6**: MCP tools and resources
7. **Phase 7**: E2E tests

## Next Steps for Development

1. Create TypeScript type definitions in `/shared/src/types.ts`
2. Add zod schemas in `/shared/src/schemas.ts`
3. Create SQL migration `0007_wbs` in `/server/storage/sql/migrations`
4. Implement FileAdapter WBS CRUD in `/server/storage/file`
5. Implement SqlAdapter WBS CRUD in `/server/storage/sql`
6. Create WBS services in `/server/services/wbsService.ts`, `/server/services/activityNetworkService.ts`
7. Add WBS REST endpoints in `/server/api`
8. Create WBS panel component in `/client/src/views/wbs`
9. Create Activity Network panel component in `/client/src/views/activityNetwork`
10. Integrate `ar-graph-view-react` package
11. Add WBS and Activity Network MCP tools
12. Add storage contract tests for both backends
13. Add integration tests for services
14. Add E2E tests (Playwright) for both hosted and file:// modes

## Conventions for Claude

- WBS CRUD in `/server/services/wbsService.ts`, Activity Networks in separate service
- UI panel components in `/client/src/views/wbs/` and `/client/src/views/activityNetwork/`
- All WBS types in `/shared/src`, schemas in `/shared/src/schemas.ts`
- Tests: storage contract, service integration, component unit tests
- MCP: tools mirror services; resources are read-only views
- Audit log every WBS and Activity Network change
- Always test both FileAdapter and SqlAdapter
