/**
 * Zod schemas for inputs to the REST API and MCP tools. Both layers validate
 * with these, so the contract is defined once.
 */
import { z } from "zod";
import { GRANULARITIES, METRIC_RANGES, METRIC_WIDGET_KINDS, ROLES } from "./types.js";
import { CELL_NAMES, PAGE_SIZES, PICTURE_WIDTHS, type PageSize } from "./report.types.js";
import { DEFAULT_PRODUCT_SOURCE, PRODUCT_DIRECTIONS, PRODUCT_TYPES } from "./product.types.js";
import {
  DEPARTMENT_STYLES,
  MAX_LINE_BENDS,
  MAX_LINE_LABEL,
  ORG_CONNECTORS,
  ORG_LAYOUTS,
} from "./organization.types.js";

const id = z.string().min(1);
const isoDateTime = z.iso.datetime({ offset: true });

export const granularitySchema = z.enum(GRANULARITIES);
export const roleSchema = z.enum(ROLES);
export const trackSchema = z.enum(["ESTIMATED", "CURRENT", "AGREED"]);
export const linkTypeSchema = z.enum(["MONITOR", "AGREEMENT"]);
export const dependencyTypeSchema = z.enum(["FS", "SS", "FF", "SF"]);

export const workingCalendarSchema = z.object({
  workingDays: z.array(z.number().int().min(0).max(6)),
  workdayStartHour: z.number().min(0).max(24),
  workdayEndHour: z.number().min(0).max(24),
  holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
});

/** Working days of a plan (0 = Sunday … 6 = Saturday); null = those of the project's calendar. */
const workingDaysSchema = z.array(z.number().int().min(0).max(6)).min(1).nullable().optional();

/** Percent done, 0–100. */
const progressSchema = z.number().min(0).max(100);

/** Project members working on a task or work package, or responsible for a product (user ids). */
const resourceIdsSchema = z
  .array(id)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "A resource is given twice");

export const loginInput = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const setupInput = z.object({
  username: z.string().min(1),
  displayName: z.string().min(1),
  email: z.string(),
  password: z.string().min(1),
});

export const createUserInput = setupInput.extend({
  isSystemAdmin: z.boolean().default(false),
  partyIds: z.array(id).default([]),
});

/**
 * A profile picture: a JPEG, PNG or WebP data URL (no SVG, which can hold
 * scripts). Kept small, because user lists carry the pictures; the client
 * scales images down before sending them.
 */
export const userPictureSchema = z
  .string()
  .max(150_000, "The picture is too large")
  .regex(
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/,
    "The picture must be a JPEG, PNG or WebP image",
  );

const newUserFields = {
  username: z.string().trim().min(1).max(100),
  displayName: z.string().trim().min(1).max(200),
  email: z.email(),
};

/** Self-registration from the sign-in page (local mode, `auth.local.allowSignUp`). */
export const signUpInput = z.object(newUserFields);

/** An administrator creates a local user, who gets an email with a set-password link. */
export const inviteUserInput = z.object({
  ...newUserFields,
  phone: z.string().trim().max(50).optional(),
  picture: userPictureSchema.nullable().optional(),
  isSystemAdmin: z.boolean().default(false),
  /** Add the user to this project right away; required unless the caller is a system administrator. */
  projectId: id.nullable().default(null),
  /** With `projectId`: the role on one plan instead of the whole project. */
  planId: id.nullable().default(null),
  role: roleSchema.default("VIEWER"),
});

/** Use a set-password link. */
export const setPasswordInput = z.object({
  token: z.string().min(1),
  password: z.string().min(1),
});

export const updateUserInput = z.object({
  version: z.number().int(),
  displayName: z.string().trim().min(1).max(200).optional(),
  email: z.union([z.email(), z.literal("")]).optional(),
  phone: z.string().trim().max(50).optional(),
  /** null removes the picture. */
  picture: userPictureSchema.nullable().optional(),
  isSystemAdmin: z.boolean().optional(),
});

export const createPartyInput = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
});

export const createProjectInput = z.object({
  name: z.string().min(1),
  projectType: z.string().default(""),
  description: z.string().default(""),
  parentProjectId: id.nullable().default(null),
  calendar: workingCalendarSchema.optional(),
});

export const updateProjectInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  projectType: z.string().optional(),
  description: z.string().optional(),
  parentProjectId: id.nullable().optional(),
  active: z.boolean().optional(),
  calendar: workingCalendarSchema.optional(),
});

export const assignRoleInput = z.object({
  userId: id,
  planId: id.nullable().default(null),
  role: roleSchema,
});

export const createPlanInput = z.object({
  name: z.string().min(1),
  planType: z.string().min(1),
  description: z.string().default(""),
  ownerPartyId: id.nullable().default(null),
  workingDays: workingDaysSchema,
});

/** Only the given fields change. Own schema: `.partial()` would fill in the defaults above. */
export const updatePlanInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  planType: z.string().min(1).optional(),
  description: z.string().optional(),
  ownerPartyId: id.nullable().optional(),
  workingDays: workingDaysSchema,
});

export const createTaskInput = z.object({
  planId: id,
  parentId: id.nullable().default(null),
  name: z.string().min(1),
  start: isoDateTime,
  duration: z.number().min(0),
  granularity: granularitySchema,
  notes: z.string().default(""),
  ownership: z.enum(["INTERNAL", "EXTERNAL"]).default("INTERNAL"),
  wbsWorkPackageId: id.nullable().optional(),
  progress: progressSchema.optional(),
  resourceIds: resourceIdsSchema.optional(),
});

export const updateTaskInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  notes: z.string().optional(),
  start: isoDateTime.optional(),
  /** When given without `duration`, the duration is recomputed from start/end. */
  end: isoDateTime.optional(),
  duration: z.number().min(0).optional(),
  granularity: granularitySchema.optional(),
  ownership: z.enum(["INTERNAL", "EXTERNAL"]).optional(),
  /** Why the schedule changes, when the change goes to other plans for approval. */
  reason: z.string().optional(),
  /** Link to a WBS Work Package; must be null or a work package (leaf element). */
  wbsWorkPackageId: id.nullable().optional(),
  /** Percent done (not for activities: theirs is rolled up). Not a schedule change. */
  progress: progressSchema.optional(),
  /** Project members working on it; the full new list. Not a schedule change. */
  resourceIds: resourceIdsSchema.optional(),
});

export const moveTaskInput = z.object({
  version: z.number().int(),
  start: isoDateTime.optional(),
  parentId: id.nullable().optional(),
  sortOrder: z.number().optional(),
});

export const addReferenceInput = z.object({
  itemId: id,
  planId: id,
  /** Link type for this reference; omitted: MONITOR. */
  linkType: linkTypeSchema.optional(),
});

/** Set the link type (MONITOR or AGREEMENT) of one reference. */
export const setReferenceTypeInput = z.object({
  type: linkTypeSchema,
  /** Additional parties that must approve on an AGREEMENT link; omitted: unchanged. */
  partyIds: z.array(id).optional(),
});

export const createDependencyInput = z.object({
  fromItemId: id,
  toItemId: id,
  /** Plan in which both tasks are shown; defaults to the successor's plan. */
  planId: id.optional(),
  type: dependencyTypeSchema.default("FS"),
  lag: z.number().default(0),
  /** Defaults to the successor's granularity. */
  lagUnit: granularitySchema.optional(),
});

/** Replace a task's predecessors within its plan, e.g. "4FS+3d; 2SS". Empty clears them. */
export const setPredecessorsInput = z.object({
  predecessors: z.string(),
  /** Plan whose task IDs the notation uses; defaults to the task's own plan (needed for external tasks). */
  planId: id.optional(),
});

/** Place a reference in the recipient plan's hierarchy. */
export const moveReferenceInput = z.object({
  version: z.number().int(),
  parentId: id.nullable(),
});

/** A local change to an AGREEMENT reference: proposed to the task's owner for approval. */
export const proposeTaskChangeInput = z.object({
  name: z.string().min(1).optional(),
  start: isoDateTime.optional(),
  /** When given without `duration`, the duration is recomputed from start/end. */
  end: isoDateTime.optional(),
  duration: z.number().min(0).optional(),
  granularity: granularitySchema.optional(),
  description: z.string().default(""),
});

export const reorderTaskInput = z.object({
  version: z.number().int(),
  direction: z.enum(["up", "down"]),
});

/**
 * Indent: make a task (or reference) a subtask of the task above it.
 * Outdent: move it up one level, right after its current parent.
 */
export const changeTaskLevelInput = z.object({
  version: z.number().int(),
  direction: z.enum(["indent", "outdent"]),
});

export const createBaselineInput = z.object({
  planId: id,
  name: z.string().min(1),
  kind: z.enum(["SNAPSHOT", "BRANCH"]),
  /** Baseline to copy from; null copies the live (Estimated) plan. */
  fromBaselineId: id.nullable().default(null),
  lock: z.boolean().default(true),
});

export const updateBaselineItemInput = z.object({
  version: z.number().int(),
  start: isoDateTime,
  duration: z.number().min(0),
  granularity: granularitySchema,
});

export const compareBaselinesInput = z.object({
  planId: id,
  /** Baselines to compare; "ESTIMATED" | "CURRENT" | "AGREED" or baseline ids. */
  against: z.array(z.string().min(1)).min(1),
});

export const createChangeRequestInput = z
  .object({
    planId: id,
    /** ESTIMATED is only valid when promoting a branch. */
    targetTrack: trackSchema,
    /** Items to accept. Empty means the whole plan. */
    itemIds: z.array(id).default([]),
    /** For promoting a what-if branch. */
    sourceBaselineId: id.nullable().default(null),
    title: z.string().min(1),
    description: z.string().default(""),
  })
  .refine((v) => v.targetTrack !== "ESTIMATED" || v.sourceBaselineId !== null, {
    message: "Only a branch can be promoted to Estimated",
    path: ["targetTrack"],
  });

export const decideApprovalInput = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
  comment: z.string().default(""),
});

const timelineRowSchema = z.object({ id: z.string().min(1), name: z.string() });
const timelineEntrySchema = z.object({
  id: z.string().min(1),
  rowId: z.string().min(1),
  itemId: id,
  planId: id,
  placement: z.enum(["above", "on", "below"]).default("on"),
  line: z.number().int().min(0).default(0),
  calloutX: z.number().int().optional(),
  calloutY: z.number().int().optional(),
});

export const createTimelineInput = z.object({
  name: z.string().min(1),
  start: isoDateTime,
  end: isoDateTime,
  scale: granularitySchema,
  rows: z.array(timelineRowSchema).default([{ id: "row-1", name: "Row 1" }]),
});

export const updateTimelineInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  start: isoDateTime.optional(),
  end: isoDateTime.optional(),
  scale: granularitySchema.optional(),
  rows: z.array(timelineRowSchema).optional(),
  entries: z.array(timelineEntrySchema).optional(),
});

export const metricWidgetSchema = z.object({
  kind: z.enum(METRIC_WIDGET_KINDS),
  wide: z.boolean(),
  range: z.enum(METRIC_RANGES),
});

export const workspaceViewStateSchema = z.object({
  expandedProjectIds: z.array(id),
  metricWidgets: z
    .array(metricWidgetSchema)
    .refine((w) => new Set(w.map((x) => x.kind)).size === w.length, "Each widget is shown once")
    .optional(),
  taskPlanId: id.optional(),
});

export const userPreferencesSchema = z.object({
  expandedProjectIds: z.array(id),
});

export const saveWorkspaceInput = z.object({
  version: z.number().int().optional(),
  name: z.string().min(1),
  layout: z.unknown(),
  /** Omitted on update: keep the stored view state. */
  viewState: workspaceViewStateSchema.nullable().optional(),
});

/** Characters of one picture's data URL, and of all in a report (saved in one request). */
export const MAX_REPORT_PICTURE = 700_000;
const MAX_REPORT_PICTURES = 4_500_000;

const reportElementBase = { id, title: z.string().default("") };
const reportPeriod = {
  rangeStart: isoDateTime.nullable().default(null),
  rangeEnd: isoDateTime.nullable().default(null),
};

/**
 * A picture in a report: JPEG only, which goes into the PDF as it is. The
 * client converts and scales uploaded images (`reportPicture.ts`).
 */
const reportPictureSchema = z
  .string()
  .max(MAX_REPORT_PICTURE, "The picture is too large")
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/, "The picture must be a JPEG image");

const headingLevel = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const pageSetup = {
  size: z
    .enum(Object.keys(PAGE_SIZES) as [PageSize, ...PageSize[]])
    .nullable()
    .default(null),
  orientation: z.enum(["portrait", "landscape"]).nullable().default(null),
};
const headerCells = z
  .object({
    left: z.string().max(500).default(""),
    center: z.string().max(500).default(""),
    right: z.string().max(500).default(""),
  })
  .default({ left: "", center: "", right: "" });

export const reportElementSchema = z.discriminatedUnion("kind", [
  z.object({ ...reportElementBase, kind: z.literal("heading"), level: headingLevel.default(1) }),
  z.object({
    ...reportElementBase,
    kind: z.literal("text"),
    text: z.string().max(50_000).default(""),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("picture"),
    image: reportPictureSchema.nullable().default(null),
    width: z.literal(PICTURE_WIDTHS).default(100),
    align: z.enum(CELL_NAMES).default("left"),
    caption: z.string().max(500).default(""),
  }),
  z.object({ ...reportElementBase, kind: z.literal("pageBreak"), ...pageSetup }),
  z.object({ ...reportElementBase, kind: z.literal("index"), levels: headingLevel.default(3) }),
  z.object({
    ...reportElementBase,
    kind: z.literal("headerFooter"),
    ...pageSetup,
    header: headerCells,
    footer: headerCells,
  }),
  z.object({ ...reportElementBase, kind: z.literal("noFrontPage") }),
  z.object({
    ...reportElementBase,
    kind: z.literal("metric"),
    metric: z.enum(METRIC_WIDGET_KINDS),
    range: z.enum(METRIC_RANGES).default("all"),
  }),
  z.object({
    ...reportElementBase,
    ...reportPeriod,
    kind: z.literal("plan"),
    planId: id.nullable().default(null),
    baselineIds: z.array(id).default([]),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("wbsList"),
    wbsProjectId: id.nullable().default(null),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("workPackages"),
    wbsProjectId: id.nullable().default(null),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("wbsGraph"),
    wbsProjectId: id.nullable().default(null),
    dependencies: z.boolean().default(false),
    caption: z.string().max(500).default(""),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("timeline"),
    timelineId: id.nullable().default(null),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("activityNetwork"),
    activityNetworkId: id.nullable().default(null),
  }),
  z.object({ ...reportElementBase, kind: z.literal("memberList") }),
  z.object({
    ...reportElementBase,
    kind: z.literal("orgChart"),
    organizationId: id.nullable().default(null),
    caption: z.string().max(500).default(""),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("orgList"),
    organizationId: id.nullable().default(null),
  }),
  z.object({
    ...reportElementBase,
    ...reportPeriod,
    kind: z.literal("taskList"),
    planId: id.nullable().default(null),
    baselineIds: z.array(id).default([]),
    kinds: z.array(z.enum(["task", "milestone", "activity"])).default([]),
    nameContains: z.string().default(""),
  }),
  z.object({
    ...reportElementBase,
    kind: z.literal("productList"),
    viewId: id.nullable().default(null),
    configurations: z.boolean().default(true),
  }),
]);

const reportElements = z
  .array(reportElementSchema)
  .max(100)
  .refine((list) => new Set(list.map((e) => e.id)).size === list.length, "Element ids are unique")
  .refine(
    (list) =>
      list.reduce((sum, e) => sum + (e.kind === "picture" ? (e.image?.length ?? 0) : 0), 0) <=
      MAX_REPORT_PICTURES,
    "The report's pictures are too large together: remove one, or split the report",
  );

export const createReportInput = z.object({
  name: z.string().trim().min(1),
  elements: reportElements.default([]),
});

export const updateReportInput = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1),
  elements: reportElements,
});

export const runReportInput = z.object({
  /** CSV is for lists: a list element, or a report whose only content is a list. */
  format: z.enum(["html", "pdf", "csv"]).default("html"),
  /** Only this element of the report. */
  elementId: id.optional(),
  /** Run against a specific baseline instead of live data. */
  asOfBaselineId: id.nullable().default(null),
});

// ============================================================================
// WBS Schemas
// ============================================================================

export const createWBSProjectInput = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  projectNumber: z.number().int().min(1),
});

export const updateWBSProjectInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  projectNumber: z.number().int().positive().optional(),
  sortOrder: z.number().int().optional(),
  /** true: make it the project's master WBS, in place of the current one. */
  isMaster: z.boolean().optional(),
});

/**
 * A new element, placed in `wbsProjectId`. A work package (the default) is also
 * added to every other WBS of the project, standalone at the top level.
 */
export const createWBSElementInput = z.object({
  wbsProjectId: id,
  isWorkPackage: z.boolean().default(true),
  parentId: id.nullable().default(null),
  title: z.string().min(1),
  description: z.string().default(""),
  /** The place among its siblings, 1 = first; default: last. Codes follow from the place. */
  sortOrder: z.number().int().min(1).optional(),
});

/**
 * Change an element: its content (title, description; checked against
 * `version`) and its place in one WBS (parent, order; in `wbsProjectId`, by
 * default a summary element's own WBS, or the master WBS; checked against
 * `placementVersion` when given). Codes follow from the place.
 */
export const updateWBSElementInput = z.object({
  version: z.number().int(),
  wbsProjectId: id.optional(),
  placementVersion: z.number().int().optional(),
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  /** Percent done of a work package (summary elements roll it up). */
  progress: progressSchema.optional(),
  /** Project members working on a work package; the full new list. */
  resourceIds: resourceIdsSchema.optional(),
  parentId: id.nullable().optional(),
  /** The place among its siblings, 1 = first; default: last under a new parent. */
  sortOrder: z.number().int().min(1).optional(),
});

export const setProgressInput = z.object({ progress: progressSchema });

export const createActivityNetworkInput = z.object({
  name: z.string().min(1),
  description: z.string().default(""),
  wbsProjectId: id.nullable().default(null),
});

export const updateActivityNetworkInput = z.object({
  version: z.number().int(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  viewState: z
    .object({
      zoom: z.number().optional(),
      panX: z.number().optional(),
      panY: z.number().optional(),
    })
    .optional(),
});

const wbsDependencyType = z.enum(["FS", "SS", "FF", "SF"]);
const wbsLagUnit = z.enum(["h", "d", "w", "mo", "y"]);

/** A dependency between two elements of one WBS: `toElementId` follows `fromElementId`. */
export const createWBSDependencyInput = z.object({
  fromElementId: id,
  toElementId: id,
  linkType: wbsDependencyType.default("FS"),
  lagValue: z.number().optional(),
  lagUnit: wbsLagUnit.optional(),
});

export const updateWBSDependencyInput = z.object({
  version: z.number().int(),
  linkType: wbsDependencyType.optional(),
  lagValue: z.number().optional(),
  lagUnit: wbsLagUnit.optional(),
});

/** Link elements in this order with Finish-to-Start dependencies (each to the next). */
export const linkWBSElementsInput = z.object({
  elementIds: z.array(id).min(2),
});

/**
 * Create a task in a plan for each work package of a WBS, in the WBS's order.
 * `skipLinked` leaves out work packages that already have tasks (in any plan);
 * `linkDependencies` links the new tasks like the work packages' dependencies.
 * With `summaryElementId`, only the work packages below that summary element.
 */
export const createWorkPackageTasksInput = z.object({
  planId: id,
  summaryElementId: id.nullable().optional(),
  skipLinked: z.boolean().default(true),
  linkDependencies: z.boolean().default(true),
  /** The earliest start; dependencies may move a task later. */
  start: isoDateTime,
  duration: z.number().min(0).default(1),
  granularity: granularitySchema.default("days"),
});

/** Link or unlink a Task to a WBS Work Package. */
export const setTaskWBSLinkInput = z.object({
  wbsWorkPackageId: id.nullable().default(null),
});

// Product schemas

const productTypeSchema = z.enum(PRODUCT_TYPES);
const productDirectionSchema = z.enum(PRODUCT_DIRECTIONS);

/** A configuration identifier: `id` for an existing one, none for a new one. */
const productConfigurationInput = z.object({
  id: id.optional(),
  identifier: z.string().trim().min(1).max(200),
  description: z.string().optional(),
});

export const createProductInput = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().default(""),
  productType: productTypeSchema,
  source: z.string().trim().max(200).default(DEFAULT_PRODUCT_SOURCE),
  configurations: z.array(productConfigurationInput).default([]),
  resourceIds: resourceIdsSchema.optional(),
  progress: progressSchema.optional(),
});

/**
 * Change a product. `configurations`, when given, is the full new list: ones
 * left out are removed (links to them become links to the product in general).
 */
export const updateProductInput = z.object({
  version: z.number().int(),
  title: z.string().trim().min(1).max(500).optional(),
  description: z.string().optional(),
  productType: productTypeSchema.optional(),
  source: z.string().trim().max(200).optional(),
  configurations: z.array(productConfigurationInput).optional(),
  /** Project members responsible for the product; the full new list. */
  resourceIds: resourceIdsSchema.optional(),
  /** Percent done, 0–100. */
  progress: progressSchema.optional(),
});

/** Use (INPUT) or produce (OUTPUT) a product in a WBS element or a task: give one of the two. */
export const createProductLinkInput = z
  .object({
    direction: productDirectionSchema,
    configurationId: id.nullable().default(null),
    wbsElementId: id.nullable().default(null),
    taskId: id.nullable().default(null),
  })
  .refine((v) => (v.wbsElementId === null) !== (v.taskId === null), {
    message: "Give either wbsElementId or taskId",
  });

export const updateProductLinkInput = z.object({
  version: z.number().int(),
  direction: productDirectionSchema.optional(),
  configurationId: id.nullable().optional(),
});

const productViewFilterSchema = z.object({
  productTypes: z.array(productTypeSchema).default([]),
  sources: z.array(z.string().trim().min(1)).default([]),
});

export const createProductViewInput = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().default(""),
  filter: productViewFilterSchema.default({ productTypes: [], sources: [] }),
});

export const updateProductViewInput = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().optional(),
  filter: productViewFilterSchema.optional(),
});

// Organization schemas

const orgConnectors = z.object({
  "2": z.enum(ORG_CONNECTORS).optional(),
  "3": z.enum(ORG_CONNECTORS).optional(),
});

/** Empty = the default name. */
const orgLineLabel = z.string().trim().max(MAX_LINE_LABEL).optional();
const orgLineLabels = z.object({ "2": orgLineLabel, "3": orgLineLabel });

export const createOrganizationInput = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().default(""),
  connectors: orgConnectors.optional(),
  lineLabels: orgLineLabels.optional(),
});

export const updateOrganizationInput = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(200).optional(),
  description: z.string().optional(),
  /** Replaces the stored connectors; a level left out is curved. */
  connectors: orgConnectors.optional(),
  /** Replaces the stored names; a level left out (or empty) has the default name. */
  lineLabels: orgLineLabels.optional(),
});

const departmentColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "A colour is written #rrggbb");

export const createDepartmentInput = z.object({
  name: z.string().trim().min(1).max(200),
  color: departmentColor.default("#2f6fde"),
  style: z.enum(DEPARTMENT_STYLES).default("light"),
});

export const updateDepartmentInput = z.object({
  version: z.number().int(),
  name: z.string().trim().min(1).max(200).optional(),
  color: departmentColor.optional(),
  style: z.enum(DEPARTMENT_STYLES).optional(),
});

const orgAnchorSchema = z.object({
  x: z.number().min(-1).max(1),
  y: z.number().min(-1).max(1),
});

const orgPointSchema = z.object({
  x: z.number().min(-1e5).max(1e5),
  y: z.number().min(-1e5).max(1e5),
});

const reportingLineSchema = z.object({
  managerId: id,
  level: z.union([z.literal(2), z.literal(3)]),
  fromAnchor: orgAnchorSchema.optional(),
  toAnchor: orgAnchorSchema.optional(),
  bends: z.array(orgPointSchema).max(MAX_LINE_BENDS).optional(),
  span: orgPointSchema.optional(),
});

/** A new position; `parentId` null = top of the organization. */
export const createPositionInput = z.object({
  parentId: id.nullable().default(null),
  title: z.string().trim().min(1).max(200),
  departmentId: id.nullable().default(null),
  /** A project member; null = vacant. */
  userId: id.nullable().default(null),
  assistant: z.boolean().default(false),
  /** The place among its siblings, 1 = first; default: last. */
  sortOrder: z.number().int().min(1).optional(),
  reportsTo: z.array(reportingLineSchema).max(10).default([]),
  /** How its subordinates are drawn. */
  layout: z.enum(ORG_LAYOUTS).optional(),
});

/**
 * Change a position. `parentId` and `sortOrder` move it (the siblings are
 * renumbered); `reportsTo` is the full new list of 2nd and 3rd reporting lines.
 */
export const updatePositionInput = z.object({
  version: z.number().int(),
  parentId: id.nullable().optional(),
  sortOrder: z.number().int().min(1).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  departmentId: id.nullable().optional(),
  userId: id.nullable().optional(),
  assistant: z.boolean().optional(),
  reportsTo: z.array(reportingLineSchema).max(10).optional(),
  layout: z.enum(ORG_LAYOUTS).optional(),
});

/** Draw the subordinates of every position on one level (1 = the top) the same way. */
export const levelLayoutInput = z.object({
  level: z.number().int().min(1).max(100),
  layout: z.enum(ORG_LAYOUTS),
});

export type LoginInput = z.infer<typeof loginInput>;
export type SetupInput = z.infer<typeof setupInput>;
export type CreateUserInput = z.infer<typeof createUserInput>;
export type SignUpInput = z.infer<typeof signUpInput>;
export type InviteUserInput = z.infer<typeof inviteUserInput>;
export type SetPasswordInput = z.infer<typeof setPasswordInput>;
export type UpdateUserInput = z.infer<typeof updateUserInput>;
export type CreatePartyInput = z.infer<typeof createPartyInput>;
export type CreateProjectInput = z.infer<typeof createProjectInput>;
export type UpdateProjectInput = z.infer<typeof updateProjectInput>;
export type AssignRoleInput = z.infer<typeof assignRoleInput>;
export type CreatePlanInput = z.infer<typeof createPlanInput>;
export type UpdatePlanInput = z.infer<typeof updatePlanInput>;
export type CreateTaskInput = z.infer<typeof createTaskInput>;
export type UpdateTaskInput = z.infer<typeof updateTaskInput>;
export type MoveTaskInput = z.infer<typeof moveTaskInput>;
export type AddReferenceInput = z.infer<typeof addReferenceInput>;
export type SetReferenceTypeInput = z.infer<typeof setReferenceTypeInput>;
export type CreateDependencyInput = z.infer<typeof createDependencyInput>;
export type SetPredecessorsInput = z.infer<typeof setPredecessorsInput>;
export type ReorderTaskInput = z.infer<typeof reorderTaskInput>;
export type ChangeTaskLevelInput = z.infer<typeof changeTaskLevelInput>;
export type MoveReferenceInput = z.infer<typeof moveReferenceInput>;
export type ProposeTaskChangeInput = z.infer<typeof proposeTaskChangeInput>;
export type CreateBaselineInput = z.infer<typeof createBaselineInput>;
export type UpdateBaselineItemInput = z.infer<typeof updateBaselineItemInput>;
export type CompareBaselinesInput = z.infer<typeof compareBaselinesInput>;
export type CreateChangeRequestInput = z.infer<typeof createChangeRequestInput>;
export type DecideApprovalInput = z.infer<typeof decideApprovalInput>;
export type CreateTimelineInput = z.infer<typeof createTimelineInput>;
export type UpdateTimelineInput = z.infer<typeof updateTimelineInput>;
export type SaveWorkspaceInput = z.infer<typeof saveWorkspaceInput>;
export type CreateReportInput = z.infer<typeof createReportInput>;
export type UpdateReportInput = z.infer<typeof updateReportInput>;
export type RunReportInput = z.infer<typeof runReportInput>;
// WBS types
export type CreateWBSProjectInput = z.infer<typeof createWBSProjectInput>;
export type UpdateWBSProjectInput = z.infer<typeof updateWBSProjectInput>;
export type CreateWBSElementInput = z.input<typeof createWBSElementInput>;
export type UpdateWBSElementInput = z.infer<typeof updateWBSElementInput>;
export type SetProgressInput = z.infer<typeof setProgressInput>;
export type CreateActivityNetworkInput = z.infer<typeof createActivityNetworkInput>;
export type UpdateActivityNetworkInput = z.infer<typeof updateActivityNetworkInput>;
export type CreateWBSDependencyInput = z.input<typeof createWBSDependencyInput>;
export type UpdateWBSDependencyInput = z.infer<typeof updateWBSDependencyInput>;
export type LinkWBSElementsInput = z.infer<typeof linkWBSElementsInput>;
export type CreateWorkPackageTasksInput = z.input<typeof createWorkPackageTasksInput>;
export type SetTaskWBSLinkInput = z.infer<typeof setTaskWBSLinkInput>;
// Product types
export type CreateProductInput = z.input<typeof createProductInput>;
export type UpdateProductInput = z.input<typeof updateProductInput>;
export type CreateProductLinkInput = z.input<typeof createProductLinkInput>;
export type UpdateProductLinkInput = z.infer<typeof updateProductLinkInput>;
export type CreateProductViewInput = z.input<typeof createProductViewInput>;
export type UpdateProductViewInput = z.input<typeof updateProductViewInput>;
// Organization types
export type CreateOrganizationInput = z.input<typeof createOrganizationInput>;
export type UpdateOrganizationInput = z.input<typeof updateOrganizationInput>;
export type CreateDepartmentInput = z.input<typeof createDepartmentInput>;
export type UpdateDepartmentInput = z.input<typeof updateDepartmentInput>;
export type CreatePositionInput = z.input<typeof createPositionInput>;
export type UpdatePositionInput = z.input<typeof updatePositionInput>;
export type LevelLayoutInput = z.input<typeof levelLayoutInput>;
