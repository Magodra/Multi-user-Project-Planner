/**
 * Mapping between entity types and SQL tables.
 *
 * Each table has `id`, `version`, `created_at`, `updated_at`, a `data` column
 * holding the entity as JSON, and real columns for every queryable field.
 * Baseline items and timeline entries are stored as rows in child tables.
 * Must match the migrations in ./migrations.
 */
import type { EntityType } from "../StorageAdapter.js";

export type ColumnKind = "string" | "number" | "boolean";

export interface ColumnSpec {
  field: string;
  column: string;
  kind: ColumnKind;
}

export interface ChildSpec {
  /** Array field on the parent entity. */
  field: string;
  table: string;
  parentColumn: string;
  /** Unique key of a child within its parent. */
  keyField: string;
  columns: ColumnSpec[];
}

export interface TableSpec {
  table: string;
  columns: ColumnSpec[];
  child?: ChildSpec;
}

const s = (field: string, column: string): ColumnSpec => ({ field, column, kind: "string" });
const projectId = s("projectId", "project_id");
const planId = s("planId", "plan_id");

export const TABLES: Record<EntityType, TableSpec> = {
  project: { table: "project", columns: [] },
  plan: { table: "plan", columns: [projectId] },
  task: {
    table: "plan_item",
    columns: [
      projectId,
      planId,
      s("parentId", "parent_id"),
      s("wbsWorkPackageId", "wbs_work_package_id"),
    ],
  },
  planItemReference: {
    table: "plan_item_reference",
    columns: [projectId, planId, s("itemId", "item_id")],
  },
  planLink: {
    table: "plan_link",
    columns: [
      projectId,
      s("fromPlanId", "from_plan_id"),
      s("toPlanId", "to_plan_id"),
      s("referenceId", "reference_id"),
    ],
  },
  dependency: {
    table: "dependency",
    columns: [projectId, s("fromItemId", "from_item_id"), s("toItemId", "to_item_id")],
  },
  baseline: {
    table: "baseline",
    columns: [projectId, planId, s("kind", "kind"), s("track", "track")],
    child: {
      field: "items",
      table: "baseline_item",
      parentColumn: "baseline_id",
      keyField: "itemId",
      columns: [
        s("itemId", "item_id"),
        s("name", "name"),
        s("parentId", "parent_id"),
        s("start", "start_at"),
        s("end", "end_at"),
        { field: "duration", column: "duration", kind: "number" },
        s("granularity", "granularity"),
        { field: "isReference", column: "is_reference", kind: "boolean" },
      ],
    },
  },
  baselineDefinition: { table: "baseline_definition", columns: [projectId, s("track", "track")] },
  changeRequest: { table: "change_request", columns: [projectId, planId, s("status", "status")] },
  approval: {
    table: "approval",
    columns: [projectId, s("changeRequestId", "change_request_id"), planId, s("status", "status")],
  },
  timeline: {
    table: "timeline",
    columns: [projectId],
    child: {
      field: "entries",
      table: "timeline_entry",
      parentColumn: "timeline_id",
      keyField: "id",
      columns: [
        s("id", "entry_id"),
        s("rowId", "row_id"),
        s("itemId", "item_id"),
        s("planId", "plan_id"),
        s("placement", "placement"),
        { field: "line", column: "line", kind: "number" },
        { field: "calloutX", column: "callout_x", kind: "number" },
        { field: "calloutY", column: "callout_y", kind: "number" },
      ],
    },
  },
  workspace: { table: "workspace", columns: [projectId, s("userId", "user_id")] },
  reportDefinition: { table: "report_definition", columns: [projectId] },
  user: { table: "app_user", columns: [s("username", "username")] },
  party: { table: "party", columns: [] },
  oauthClient: { table: "oauth_client", columns: [] },
  roleAssignment: {
    table: "role_assignment",
    columns: [projectId, s("userId", "user_id"), planId],
  },
  auditLog: { table: "audit_log", columns: [projectId, s("entityId", "entity_id")] },
  wbsProject: {
    table: "wbs_project",
    columns: [projectId, { field: "sortOrder", column: "sort_order", kind: "number" }],
  },
  wbsElement: {
    table: "wbs_element",
    columns: [
      projectId,
      s("wbsProjectId", "wbs_project_id"),
      s("parentId", "parent_id"),
      { field: "isWorkPackage", column: "is_work_package", kind: "boolean" },
      { field: "sortOrder", column: "sort_order", kind: "number" },
    ],
  },
  activityNetwork: {
    table: "activity_network",
    columns: [projectId, s("wbsProjectId", "wbs_project_id")],
  },
  activityNetworkLink: {
    table: "activity_network_link",
    columns: [
      s("activityNetworkId", "activity_network_id"),
      s("fromWorkPackageId", "from_work_package_id"),
      s("toWorkPackageId", "to_work_package_id"),
    ],
  },
  wbsPlacement: {
    table: "wbs_placement",
    columns: [
      projectId,
      s("wbsProjectId", "wbs_project_id"),
      s("elementId", "element_id"),
      s("parentId", "parent_id"),
    ],
  },
  wbsDependency: {
    table: "wbs_dependency",
    columns: [
      projectId,
      s("wbsProjectId", "wbs_project_id"),
      s("fromElementId", "from_element_id"),
      s("toElementId", "to_element_id"),
    ],
  },
  product: { table: "product", columns: [projectId] },
  productLink: {
    table: "product_link",
    columns: [
      projectId,
      s("productId", "product_id"),
      s("wbsElementId", "wbs_element_id"),
      s("taskId", "task_id"),
    ],
  },
  productView: { table: "product_view", columns: [projectId] },
  organization: { table: "organization", columns: [projectId] },
  orgPosition: {
    table: "org_position",
    columns: [
      projectId,
      s("organizationId", "organization_id"),
      s("parentId", "parent_id"),
      s("userId", "user_id"),
    ],
  },
  department: { table: "department", columns: [projectId] },
};
