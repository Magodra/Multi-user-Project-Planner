// WBS Type Definitions Skeleton
// File: shared/src/wbs.types.ts (to be created)
// Add these to shared/src/types.ts or create a separate wbs.types.ts

/**
 * Work Breakdown Structure (WBS) Types
 * Independent of Plans; allows hierarchical organization of project work.
 */

export interface WBSProject extends Versioned {
  id: string;
  projectId: string;        // FK to Project
  name: string;             // e.g. "Main WBS", "Phase 2 WBS"
  description?: string;
  projectNumber: number;    // root level index (e.g. 1, 2, ...)
  sortOrder: number;        // position among WBSProjects in this Project
}

export interface WBSElement extends Versioned {
  id: string;
  wbsProjectId: string;     // FK to WBSProject
  parentId: string | null;  // parent WBSElement (null = root under WBSProject)
  title: string;            // display name
  code: string;             // unique within WBSProject siblings; e.g. "1", "1.1", "1.1.2"
  description?: string;
  wbsIndex: number;         // 1-based index among siblings at this level
  calculatedWBSCode: string; // computed: concatenated codes; e.g. "1.1.2"
  sortOrder: number;        // position among siblings
  isWorkPackage: boolean;   // derived: true if no children (leaf)
}

export interface ActivityNetwork extends Versioned {
  id: string;
  projectId: string;
  wbsProjectId: string | null;  // null = project-wide; show all work packages
  name: string;
  description?: string;
  
  // Network display configuration (UI state)
  viewState?: {
    zoom?: number;
    panX?: number;
    panY?: number;
  };
}

export interface ActivityNetworkLink extends Versioned {
  id: string;
  activityNetworkId: string;
  fromWorkPackageId: string;      // FK to WBSElement (must have isWorkPackage=true)
  toWorkPackageId: string;        // FK to WBSElement (must have isWorkPackage=true)
  linkType: "FS" | "SS" | "FF" | "SF";  // Finish-Start, Start-Start, Finish-Finish, Start-Finish
  lagValue?: number;              // e.g. 2, -1 (negative = lead)
  lagUnit?: "h" | "d" | "w" | "mo" | "y";  // hour, day, week, month, year
}

// Resolved/hydrated views (for API responses)

export interface ResolvedWBSElement extends WBSElement {
  children: ResolvedWBSElement[];  // immediate children, recursively hydrated
  taskLinkCount: number;           // number of Tasks linking to this Work Package (if isWorkPackage)
}

export interface ResolvedActivityNetwork extends ActivityNetwork {
  workPackages: WBSElement[];      // Work Packages in this network
  links: ActivityNetworkLink[];    // All edges in this network
}

// API Input/Output Types

export interface CreateWBSProjectInput {
  name: string;
  description?: string;
  projectNumber: number;
}

export interface UpdateWBSProjectInput {
  name?: string;
  description?: string;
  sortOrder?: number;
}

export interface CreateWBSElementInput {
  wbsProjectId: string;
  parentId: string | null;  // null = root under WBSProject
  title: string;
  code: string;
  description?: string;
  sortOrder?: number;      // defaults to append at end
}

export interface UpdateWBSElementInput {
  title?: string;
  code?: string;
  description?: string;
  parentId?: string | null;
  sortOrder?: number;
}

export interface CreateActivityNetworkInput {
  name: string;
  description?: string;
  wbsProjectId?: string | null;  // null = project-wide
}

export interface UpdateActivityNetworkInput {
  name?: string;
  description?: string;
  viewState?: ActivityNetwork["viewState"];
}

export interface CreateActivityNetworkLinkInput {
  fromWorkPackageId: string;
  toWorkPackageId: string;
  linkType: "FS" | "SS" | "FF" | "SF";
  lagValue?: number;
  lagUnit?: "h" | "d" | "w" | "mo" | "y";
}

export interface UpdateActivityNetworkLinkInput {
  linkType?: "FS" | "SS" | "FF" | "SF";
  lagValue?: number;
  lagUnit?: "h" | "d" | "w" | "mo" | "y";
}

// Extended Task type (add to existing Task interface)
declare global {
  interface Task {
    wbsWorkPackageId?: string | null;  // optional FK to WBSElement (only if isWorkPackage=true)
  }
}

// Audit Log Event Types

export type WBSAuditEventType =
  | "create_wbs_project"
  | "update_wbs_project"
  | "delete_wbs_project"
  | "create_wbs_element"
  | "update_wbs_element"
  | "delete_wbs_element"
  | "create_activity_network"
  | "update_activity_network"
  | "delete_activity_network"
  | "create_activity_network_link"
  | "update_activity_network_link"
  | "delete_activity_network_link"
  | "link_task_to_work_package"
  | "unlink_task_from_work_package";

export interface WBSDeleteCascadeInfo {
  deletedElements: number;
  removedTaskLinks: number;
  removedFromNetworks: number;
  removedLinks: number;
}

// Storage Query Filters

export interface WBSProjectFilter {
  projectId?: string;
  sortOrder?: number;
}

export interface WBSElementFilter {
  wbsProjectId?: string;
  parentId?: string;
  isWorkPackage?: boolean;
  sortOrder?: number;
}

export interface ActivityNetworkFilter {
  projectId?: string;
  wbsProjectId?: string | null;
}

export interface ActivityNetworkLinkFilter {
  activityNetworkId?: string;
  fromWorkPackageId?: string;
  toWorkPackageId?: string;
}

// Validation/Constraint Types

export interface WBSHierarchyError {
  type: "cycle" | "invalid-parent" | "not-leaf" | "code-duplicate";
  message: string;
  elementId?: string;
  targetId?: string;
}

export interface WBSLinkValidationError {
  type: "cycle-detected" | "not-work-package" | "network-not-found" | "same-node";
  message: string;
  fromId?: string;
  toId?: string;
}

// MCP Tool Input/Output

export interface MCPWBSTreeNode extends WBSElement {
  children?: MCPWBSTreeNode[];
}

export interface MCPActivityNetworkInfo {
  network: ActivityNetwork;
  workPackages: WBSElement[];
  edges: Array<{
    from: string;      // Work Package ID
    to: string;
    type: "FS" | "SS" | "FF" | "SF";
    lag?: { value: number; unit: string };
  }>;
}
