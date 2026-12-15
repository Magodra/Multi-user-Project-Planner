/**
 * Work Breakdown Structure (WBS) types
 *
 * Independent of Plans. A project can have several WBSes (WBSProject), each a
 * different hierarchy over the same work: one organisation-oriented, another
 * product-oriented, and so on.
 *
 * - Work packages (WBSElement with isWorkPackage) belong to the project and
 *   exist in every WBS and activity network. Tasks link to them.
 * - Summary elements belong to one WBS and arrange the work packages there.
 * - Where an element sits in a WBS (parent, order) is its WBSPlacement in that
 *   WBS; its code there follows from its place. A work package not placed under a summary element is standalone
 *   at the WBS's top level.
 */

import type { IsoDateTime, Task, UUID, Versioned } from "./types.js";

/**
 * Root level of a WBS in a project.
 * A project can have multiple WBSProjects, each with its own hierarchy.
 */
export interface WBSProject extends Versioned {
  projectId: UUID;
  name: string; // e.g. "Organisation", "Product"
  description?: string;
  /** Top-level index number, e.g. 1, 2, 3 for different WBSProjects in same project */
  projectNumber: number;
  /** Position among other WBSProjects in this project */
  sortOrder: number;
  /**
   * The project's master WBS: its codes identify the work packages wherever
   * they are named outside a WBS. Exactly one per project (the first created,
   * until another is chosen).
   */
  isMaster: boolean;
}

/** A WBS element's content and kind. Its place in each WBS is a WBSPlacement. */
export interface WBSElement extends Versioned {
  projectId: UUID;
  /** A summary element's WBS; null for a work package, which every WBS of the project shares. */
  wbsProjectId: UUID | null;
  title: string;
  description?: string;
  /**
   * The kind, chosen when the element is created: a work package (shared by
   * every WBS, never has sub-elements) or a summary element (one WBS; may have
   * sub-elements, also none).
   */
  isWorkPackage: boolean;
  /** A work package's percent done, 0–100 (missing = 0). Summary elements roll it up. */
  progress?: number;
  /** Project members working on a work package (user ids; missing = none). */
  resourceIds?: UUID[];
  /** Legacy, before placements (stored on the element): converted at startup. */
  parentId?: UUID | null;
  code?: string;
  calculatedWBSCode?: string;
  sortOrder?: number;
  wbsIndex?: number;
}

/** Where an element sits in one WBS. A summary element has one; a work package one per WBS. */
export interface WBSPlacement extends Versioned {
  projectId: UUID;
  wbsProjectId: UUID;
  elementId: UUID;
  /** The summary element above it in this WBS; null = top level. */
  parentId: UUID | null;
  /** Orders the siblings; gaps and, in older data, equal values are fine. */
  sortOrder: number;
  /** Legacy, from when users set codes: only orders siblings with the same sortOrder. */
  code?: string;
}

/** An element as placed in one WBS (`wbsProjectId`): what the WBS APIs return. */
export interface WBSNode {
  /** The element's id. */
  id: UUID;
  projectId: UUID;
  /** The WBS this view is of. */
  wbsProjectId: UUID;
  title: string;
  description?: string;
  isWorkPackage: boolean;
  /** The element's version (title, description). */
  version: number;
  /** The placement's version (parent, order); 0 = not stored yet (standalone). */
  placementVersion: number;
  parentId: UUID | null;
  /** The place among its siblings: 1, 2, 3… */
  sortOrder: number;
  /** The code in this WBS, e.g. "1.2.3": the place of each element from the top down. */
  calculatedWBSCode: string;
  /** A work package's code in the master WBS; null in the master itself and for summary elements. */
  masterWBSCode: string | null;
  /**
   * Percent done: a work package's own (0 when not set); a summary element's is
   * the mean of the work packages below it in this WBS, null when it has none.
   */
  progress: number | null;
  /** A work package's resources: project members working on it (user ids). */
  resourceIds?: UUID[];
}

/** A work package outside any WBS, with its code in the project's master WBS (null: no WBS). */
export interface WorkPackage extends WBSElement {
  wbsCode: string | null;
}

/** A task linked to a work package (`Task.wbsWorkPackageId`), for display. */
export interface WorkPackageTask {
  taskId: UUID;
  projectId: UUID;
  planId: UUID;
  planName: string;
  taskNumber: number;
  name: string;
  start: IsoDateTime;
  /** The task's end: the last instant of the task (its date for a milestone). */
  finish: IsoDateTime;
}

/** The tasks linked to a work package, from any plan and project, by start. */
export interface WorkPackageTasks {
  tasks: WorkPackageTask[];
  /** How many more there are in plans the user cannot read. */
  hidden: number;
}

/** The result of creating tasks for the work packages of a WBS. */
export interface WorkPackageTasksCreated {
  /** The new tasks, in the WBS's order. */
  tasks: Task[];
  /** Work packages left out because they already had tasks. */
  skipped: number;
  /** Dependencies created between the tasks. */
  dependencies: number;
}

/** What a work package is used by: products it uses and produces, and tasks linked to it. */
export interface WorkPackageUsage {
  /** Links to products it uses (`INPUT`). */
  inputProducts: number;
  /** Links to products it produces (`OUTPUT`). */
  outputProducts: number;
  /** Tasks linked to it, in any plan (also plans the user cannot read). */
  tasks: number;
}

/** The connection between a task and its work package. */
export interface TaskWorkPackageLink extends WorkPackageTask {
  workPackageId: UUID;
  /** Null when the work package is in a project the user cannot read. */
  workPackageTitle: string | null;
  /** Its code in its project's master WBS. */
  workPackageCode: string | null;
}

export interface TaskWorkPackageLinks {
  links: TaskWorkPackageLink[];
  /** How many more there are for tasks in plans the user cannot read. */
  hidden: number;
}

/**
 * Activity network: a named graph of work package dependencies.
 * Nodes are WBS Work Packages; edges show task dependencies.
 * Scoped to one WBSProject or project-wide (if wbsProjectId is null).
 *
 * Activity Networks are UI-only: not versioned through baselines,
 * not part of approval workflows.
 */
export interface ActivityNetwork extends Versioned {
  projectId: UUID;
  /**
   * FK to WBSProject, or null for project-wide network
   * (shows all work packages from all WBSProjects in the project)
   */
  wbsProjectId: UUID | null;
  name: string;
  description?: string;
  /**
   * Network UI state: zoom level and pan position.
   * Optional; initialized on first render.
   */
  viewState?: {
    zoom?: number;
    panX?: number;
    panY?: number;
  };
}

/** Dependency types: Finish-to-Start, Start-to-Start, Finish-to-Finish, Start-to-Finish. */
export type WBSDependencyType = "FS" | "SS" | "FF" | "SF";
/** Lag units: hours, days, weeks, months, years. */
export type WBSLagUnit = "h" | "d" | "w" | "mo" | "y";

/**
 * Dependency between two WBS elements: the successor (`toElementId`) follows
 * the predecessor (`fromElementId`). Between two work packages it belongs to
 * the project (`wbsProjectId` null) and every WBS and activity network shows
 * it; with a summary element it belongs to that element's WBS. Not versioned
 * through baselines.
 */
export interface WBSDependency extends Versioned {
  projectId: UUID;
  /** The WBS of the summary element it involves; null between two work packages. */
  wbsProjectId: UUID | null;
  /** The predecessor. */
  fromElementId: UUID;
  /** The successor. */
  toElementId: UUID;
  linkType: WBSDependencyType;
  /** Lag in `lagUnit`; negative = lead. */
  lagValue?: number;
  lagUnit?: WBSLagUnit;
}

/**
 * Legacy: a dependency stored per activity network, before dependencies
 * belonged to the WBS. Stored ones are converted to WBSDependency at startup
 * (`WBSService.convertNetworkLinks`).
 */
export interface ActivityNetworkLink extends Versioned {
  projectId: UUID; // For FileAdapter path resolution (projects/<projectId>/wbs/networkLinks.json)
  activityNetworkId: UUID;
  /** FK to WBSElement; must have isWorkPackage=true */
  fromWorkPackageId: UUID;
  /** FK to WBSElement; must have isWorkPackage=true */
  toWorkPackageId: UUID;
  /** Dependency type: Finish-Start, Start-Start, Finish-Finish, Start-Finish */
  linkType: "FS" | "SS" | "FF" | "SF";
  /** Lag value, e.g. 2 or -1 (lead) */
  lagValue?: number;
  /** Lag unit: hour, day, week, month, year */
  lagUnit?: "h" | "d" | "w" | "mo" | "y";
}

/**
 * Resolved/hydrated WBSElement view for API responses.
 * Includes immediate children recursively.
 */
export interface ResolvedWBSElement extends WBSElement {
  children: ResolvedWBSElement[];
  /** Count of Tasks linking to this work package (if isWorkPackage=true) */
  taskLinkCount: number;
}

// ============================================================================
// Cascade Information (for audit log)
// ============================================================================

export interface WBSDeleteCascadeInfo {
  deletedElements: number;
  removedTaskLinks: number;
  removedFromNetworks: number;
  removedLinks: number;
  /** Work packages below a deleted summary element, now standalone at the top level of its WBS. */
  liftedWorkPackages?: number;
  /** Uses of products by the deleted elements (product links), removed with them. */
  removedProductLinks?: number;
}
