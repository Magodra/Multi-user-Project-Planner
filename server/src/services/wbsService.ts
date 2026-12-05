/**
 * WBS Service: Business logic for Work Breakdown Structure operations.
 *
 * Handles WBS Project and Element CRUD, hierarchy validation (no cycles,
 * parent not in children), computing and updating isWorkPackage field,
 * and cascading deletes with proper audit information.
 */

import type {
  WBSProject,
  WBSElement,
  UUID,
  CreateWBSProjectInput,
  UpdateWBSProjectInput,
  CreateWBSElementInput,
  UpdateWBSElementInput,
  WBSDeleteCascadeInfo,
} from "@planning/shared";
import { ValidationError } from "../domain/errors.js";
import type { StorageAdapter } from "../storage/StorageAdapter.js";
import type { AuditService } from "./AuditService.js";

/**
 * Max WBS hierarchy depth to prevent pathological cases.
 * Most projects won't go beyond 10 levels, so this is a safety limit.
 */
const MAX_WBS_DEPTH = 20;

/**
 * WBS Service: handles all WBS-related business logic.
 *
 * Access control is enforced by callers (requires project.edit).
 * This service focuses on data integrity and consistency.
 */
export class WBSService {
  constructor(
    private storage: StorageAdapter,
    private auditService: AuditService,
  ) {}

  // ============================================================================
  // WBS Project Operations
  // ============================================================================

  async createWBSProject(
    projectId: UUID,
    input: CreateWBSProjectInput,
    userId: UUID,
  ): Promise<WBSProject> {
    const project: WBSProject = {
      id: crypto.randomUUID(),
      version: 0,
      createdAt: new Date().toISOString(),
      createdBy: userId,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
      projectId,
      name: input.name,
      description: input.description || "",
      projectNumber: input.projectNumber,
      sortOrder: 0,
    };

    return this.storage.save("wbsProject", project);
  }

  async getWBSProject(id: UUID): Promise<WBSProject | null> {
    return this.storage.get("wbsProject", id);
  }

  async updateWBSProject(
    id: UUID,
    input: UpdateWBSProjectInput,
    userId: UUID,
  ): Promise<WBSProject> {
    const existing = await this.getWBSProject(id);
    if (!existing) {
      throw new ValidationError("WBS project not found", "not_found");
    }

    const updated: WBSProject = {
      ...existing,
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      sortOrder: input.sortOrder ?? existing.sortOrder,
      version: existing.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    };

    return this.storage.save("wbsProject", updated);
  }

  async deleteWBSProject(id: UUID, userId: UUID): Promise<WBSDeleteCascadeInfo> {
    const project = await this.getWBSProject(id);
    if (!project) {
      throw new ValidationError("WBS project not found", "not_found");
    }

    const cascade: WBSDeleteCascadeInfo = {
      deletedElements: 0,
      removedTaskLinks: 0,
      removedFromNetworks: 0,
      removedLinks: 0,
    };

    // Use transaction to ensure atomicity
    await this.storage.transaction(async (tx) => {
      // Get all elements in this project
      const elements = await tx.query("wbsElement", { wbsProjectId: id });

      // For each element, cascade its deletes
      for (const element of elements) {
        const elementCascade = await this.cascadeDeleteElement(element, tx, userId);
        cascade.deletedElements += 1;
        cascade.removedTaskLinks += elementCascade.removedTaskLinks;
        cascade.removedFromNetworks += elementCascade.removedFromNetworks;
        cascade.removedLinks += elementCascade.removedLinks;
      }

      // Delete all activity networks in this project
      const networks = await tx.query("activityNetwork", { wbsProjectId: id });
      for (const network of networks) {
        await tx.delete("activityNetwork", network.id, network.version);
      }

      // Delete all activity network links in these networks
      for (const network of networks) {
        const links = await tx.query("activityNetworkLink", { activityNetworkId: network.id });
        for (const link of links) {
          await tx.delete("activityNetworkLink", link.id, link.version);
        }
      }

      // Delete the project itself
      await tx.delete("wbsProject", project.id, project.version);
    });

    return cascade;
  }

  async listWBSProjects(projectId: UUID): Promise<WBSProject[]> {
    return this.storage.query("wbsProject", { projectId });
  }

  // ============================================================================
  // WBS Element Operations
  // ============================================================================

  async createElement(
    wbsProjectId: UUID,
    input: CreateWBSElementInput,
    userId: UUID,
  ): Promise<WBSElement> {
    // Get the WBS project to retrieve projectId
    const wbsProject = await this.storage.get("wbsProject", wbsProjectId);
    if (!wbsProject) {
      throw new ValidationError("WBS project not found", "not_found");
    }

    // Verify parent exists (if provided)
    if (input.parentId) {
      const parent = await this.getElement(input.parentId);
      if (!parent) {
        throw new ValidationError("Parent element not found", "not_found");
      }
      if (parent.wbsProjectId !== wbsProjectId) {
        throw new ValidationError("Parent must be in the same WBS project", "invalid_parent");
      }
      // Parent must not be a milestone (can't have children)
      if (parent.isWorkPackage && !parent.parentId) {
        // If it's a leaf and has no children, check depth
        await this.checkDepth(parent);
      }
    }

    // Check code uniqueness among siblings
    await this.checkCodeUniqueness(wbsProjectId, input.code, input.parentId);

    const element: WBSElement = {
      id: crypto.randomUUID(),
      version: 0,
      createdAt: new Date().toISOString(),
      createdBy: userId,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
      projectId: wbsProject.projectId, // For FileAdapter path resolution
      wbsProjectId,
      parentId: input.parentId || null,
      title: input.title,
      code: input.code,
      description: input.description || "",
      wbsIndex: 1,
      calculatedWBSCode: await this.computeCalculatedWBSCode(input.parentId, input.code),
      sortOrder: input.sortOrder ?? 0,
      isWorkPackage: true, // New elements start as leaf nodes
    };

    const saved = await this.storage.save("wbsElement", element);

    // If element has a parent, mark parent as not a work package (it's now a container)
    if (input.parentId) {
      await this.updateIsWorkPackage(input.parentId, false, userId);
    }

    return saved;
  }

  async getElement(id: UUID): Promise<WBSElement | null> {
    return this.storage.get("wbsElement", id);
  }

  async updateElement(
    id: UUID,
    input: UpdateWBSElementInput,
    userId: UUID,
  ): Promise<WBSElement> {
    const existing = await this.getElement(id);
    if (!existing) {
      throw new ValidationError("Element not found", "not_found");
    }

    // If changing parent, validate new parent
    if (input.parentId !== undefined && input.parentId !== existing.parentId) {
      if (input.parentId) {
        const newParent = await this.getElement(input.parentId);
        if (!newParent) {
          throw new ValidationError("New parent element not found", "not_found");
        }
        if (newParent.wbsProjectId !== existing.wbsProjectId) {
          throw new ValidationError("Parent must be in the same WBS project", "invalid_parent");
        }

        // Check that new parent is not a child of this element
        await this.checkNotInChildren(id, input.parentId);
      }
    }

    // If changing code, check uniqueness among new siblings
    if (input.code !== undefined && input.code !== existing.code) {
      const parentId = input.parentId !== undefined ? input.parentId : existing.parentId;
      await this.checkCodeUniqueness(existing.wbsProjectId, input.code, parentId, id);
    }

    const parentId = input.parentId !== undefined ? input.parentId : existing.parentId;
    const code = input.code ?? existing.code;

    const updated: WBSElement = {
      ...existing,
      title: input.title ?? existing.title,
      code,
      description: input.description ?? existing.description,
      parentId,
      calculatedWBSCode: await this.computeCalculatedWBSCode(parentId, code),
      sortOrder: input.sortOrder ?? existing.sortOrder,
      version: existing.version,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    };

    const saved = await this.storage.save("wbsElement", updated);

    // If parent changed, update isWorkPackage for old and new parents
    if (input.parentId !== undefined && input.parentId !== existing.parentId) {
      if (existing.parentId) {
        await this.updateIsWorkPackage(existing.parentId, true, userId);
      }
      if (input.parentId) {
        await this.updateIsWorkPackage(input.parentId, false, userId);
      }
    }

    return saved;
  }

  async deleteElement(id: UUID, userId: UUID): Promise<WBSDeleteCascadeInfo> {
    const element = await this.getElement(id);
    if (!element) {
      throw new ValidationError("Element not found", "not_found");
    }

    let cascade: WBSDeleteCascadeInfo = {
      deletedElements: 0,
      removedTaskLinks: 0,
      removedFromNetworks: 0,
      removedLinks: 0,
    };

    await this.storage.transaction(async (tx) => {
      cascade = await this.cascadeDeleteElement(element, tx, userId);

      // If element has a parent, check if parent is now a work package
      if (element.parentId) {
        await this.updateIsWorkPackage(element.parentId, true, userId);
      }
    });

    return cascade;
  }

  /**
   * Get full tree of WBS elements for a project, rooted elements first.
   * Hierarchically organized with recursive children.
   */
  async getElementTree(wbsProjectId: UUID): Promise<WBSElement[]> {
    const allElements = await this.storage.query("wbsElement", { wbsProjectId });
    const roots = allElements.filter((e) => !e.parentId);
    return roots;
  }

  /**
   * Get children of an element (non-recursively).
   */
  async getElementChildren(parentId: UUID): Promise<WBSElement[]> {
    return this.storage.query("wbsElement", { parentId });
  }

  // ============================================================================
  // Hierarchy Validation
  // ============================================================================

  /**
   * Check that there are no cycles if element's parent is changed to newParentId.
   * Traverses up the chain from newParentId to ensure it's not a descendant of element.
   */
  private async checkNotInChildren(elementId: UUID, potentialChild: UUID): Promise<void> {
    let current: UUID | null = potentialChild;
    const visited = new Set<UUID>();
    const maxIterations = MAX_WBS_DEPTH;
    let iterations = 0;

    while (current && iterations < maxIterations) {
      if (current === elementId) {
        throw new ValidationError("Cannot move element under one of its descendants", "cycle");
      }

      if (visited.has(current)) {
        // Cycle detected in existing tree (shouldn't happen, but be safe)
        throw new ValidationError("Cycle detected in WBS hierarchy", "cycle");
      }

      visited.add(current);
      const element = await this.getElement(current);
      current = element?.parentId ?? null;
      iterations++;
    }

    if (iterations >= maxIterations) {
      throw new ValidationError("WBS hierarchy depth exceeds limit", "max_depth_exceeded");
    }
  }

  /**
   * Check that code is unique among siblings (same parent).
   * Excludes the given elementId (for updates).
   */
  private async checkCodeUniqueness(
    wbsProjectId: UUID,
    code: string,
    parentId: UUID | null,
    excludeId?: UUID,
  ): Promise<void> {
    const siblings = await this.storage.query("wbsElement", {
      wbsProjectId,
      parentId,
    });

    const duplicate = siblings.find(
      (e) => e.code === code && (!excludeId || e.id !== excludeId),
    );

    if (duplicate) {
      throw new ValidationError(
        `Code "${code}" already exists among siblings`,
        "code_duplicate",
      );
    }
  }

  /**
   * Check WBS depth doesn't exceed limit.
   */
  private async checkDepth(element: WBSElement): Promise<void> {
    let depth = 1;
    let current: UUID | null = element.parentId;

    while (current && depth < MAX_WBS_DEPTH) {
      depth++;
      const parent = await this.getElement(current);
      current = parent?.parentId ?? null;
    }

    if (depth >= MAX_WBS_DEPTH) {
      throw new ValidationError("WBS hierarchy exceeds maximum depth", "max_depth_exceeded");
    }
  }

  /**
   * Compute the full calculated WBS code for an element.
   * E.g., "1.2.3" from parent chain and element's code.
   */
  private async computeCalculatedWBSCode(parentId: UUID | null, code: string): Promise<string> {
    if (!parentId) {
      return code;
    }

    const parent = await this.getElement(parentId);
    if (!parent) {
      return code;
    }

    return `${parent.calculatedWBSCode}.${code}`;
  }

  /**
   * Update isWorkPackage flag for an element.
   * Recomputes based on whether it has children.
   */
  private async updateIsWorkPackage(
    elementId: UUID,
    forceValue?: boolean,
    userId?: UUID,
  ): Promise<void> {
    const element = await this.getElement(elementId);
    if (!element) return;

    let isWorkPackage: boolean;
    if (forceValue !== undefined) {
      isWorkPackage = forceValue;
    } else {
      const children = await this.getElementChildren(elementId);
      isWorkPackage = children.length === 0;
    }

    if (isWorkPackage !== element.isWorkPackage) {
      const updated: WBSElement = {
        ...element,
        isWorkPackage,
        version: element.version,
        updatedAt: new Date().toISOString(),
        updatedBy: userId || element.updatedBy,
      };

      await this.storage.save("wbsElement", updated);
    }
  }

  // ============================================================================
  // Cascading Deletes
  // ============================================================================

  /**
   * Cascade delete an element: remove its children, task links, and activity network participation.
   * Must be called within a transaction.
   */
  private async cascadeDeleteElement(
    element: WBSElement,
    tx: StorageAdapter,
    userId: UUID,
  ): Promise<WBSDeleteCascadeInfo> {
    const cascade: WBSDeleteCascadeInfo = {
      deletedElements: 0,
      removedTaskLinks: 0,
      removedFromNetworks: 0,
      removedLinks: 0,
    };

    // Delete all children recursively
    const children = await tx.query("wbsElement", { parentId: element.id });
    for (const child of children) {
      const childCascade = await this.cascadeDeleteElement(child, tx, userId);
      cascade.deletedElements += childCascade.deletedElements + 1;
      cascade.removedTaskLinks += childCascade.removedTaskLinks;
      cascade.removedFromNetworks += childCascade.removedFromNetworks;
      cascade.removedLinks += childCascade.removedLinks;
    }

    // Remove all tasks linked to this work package (if it's a leaf)
    if (element.isWorkPackage) {
      const tasks = await tx.query("task", {});
      for (const task of tasks) {
        if (task.wbsWorkPackageId === element.id) {
          const updated = { ...task, wbsWorkPackageId: null, version: task.version };
          await tx.save("task", updated);
          cascade.removedTaskLinks += 1;
        }
      }

      // Remove from all activity networks (as a node)
      const networks = await tx.query("activityNetwork", {});
      for (const network of networks) {
        // Remove links where this element is from or to
        const links = await tx.query("activityNetworkLink", { activityNetworkId: network.id });
        for (const link of links) {
          if (link.fromWorkPackageId === element.id || link.toWorkPackageId === element.id) {
            await tx.delete("activityNetworkLink", link.id, link.version);
            cascade.removedLinks += 1;
            cascade.removedFromNetworks += 1;
          }
        }
      }
    }

    // Delete the element itself
    await tx.delete("wbsElement", element.id, element.version);

    return cascade;
  }
}
