/**
 * Work Breakdown Structure (WBS) types
 *
 * Independent of Plans; allows hierarchical organization of project work.
 * WBSProject → WBSElement (tree) → WBSWorkPackage (leaf nodes that can link to Tasks)
 */

import type { UUID, Versioned } from "./types.js";

/**
 * Root level of a WBS in a project.
 * A project can have multiple WBSProjects, each with its own hierarchy.
 */
export interface WBSProject extends Versioned {
  projectId: UUID;
  name: string; // e.g. "Main WBS", "Phase 2 WBS"
  description?: string;
  /** Top-level index number, e.g. 1, 2, 3 for different WBSProjects in same project */
  projectNumber: number;
  /** Position among other WBSProjects in this project */
  sortOrder: number;
}

/**
 * A node in the WBS hierarchy.
 * Can be a container (parent) or a leaf node (work package).
 * The kind (container vs work package) is derived from whether it has children.
 */
export interface WBSElement extends Versioned {
  projectId: UUID; // For FileAdapter path resolution (projects/<projectId>/wbs/elements/)
  wbsProjectId: UUID;
  /** Parent element ID; null means this is the root under a WBSProject */
  parentId: UUID | null;
  title: string; // e.g. "Phase 1", "Requirements"
  /**
   * Code within this level, e.g. "1", "1.1", "1.1.2"
   * Unique among siblings (same parent).
   * Full hierarchical path is in calculatedWBSCode.
   */
  code: string;
  description?: string;
  /** 1-based index position among siblings at this level */
  wbsIndex: number;
  /**
   * Full hierarchical WBS code, e.g. "1.1.2"
   * Computed from parent chain and stored for display efficiency.
   * Recomputed whenever parentId changes.
   */
  calculatedWBSCode: string;
  /** Position for reordering among siblings */
  sortOrder: number;
  /**
   * Derived field: true if this element has no children (leaf node = work package).
   * Stored for query performance, never stored separately.
   * Recalculated on every child add/remove.
   */
  isWorkPackage: boolean;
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

/**
 * Dependency edge in an Activity Network.
 * Represents a task dependency between two work packages.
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

/**
 * Resolved ActivityNetwork view for API responses.
 * Includes all work packages and links in the network.
 */
export interface ResolvedActivityNetwork extends ActivityNetwork {
  workPackages: WBSElement[];
  links: ActivityNetworkLink[];
}

// ============================================================================
// Cascade Information (for audit log)
// ============================================================================

export interface WBSDeleteCascadeInfo {
  deletedElements: number;
  removedTaskLinks: number;
  removedFromNetworks: number;
  removedLinks: number;
}
